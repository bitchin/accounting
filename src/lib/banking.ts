// Банкови сметки, прихващания, лихви за забава и покани за плащане към длъжници
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { db } from "./db";
import { listInvoices, NOW, type InvoiceRow } from "./queries";

type Q = PGlite | Transaction;

export const BANK_DDL = `
create table if not exists bank_accounts (code text primary key references accounts(code), name text not null, iban text not null default '',
  currency text not null default 'EUR', active boolean not null default true);
create table if not exists offsets (id serial primary key, date date not null, out_invoice_id int not null, in_invoice_id int not null, amount int not null, note text, created_at timestamptz default now());
alter table offsets add column if not exists third_party text;
create table if not exists interest_charges (id serial primary key, invoice_id int not null, date date not null, date_from date not null, date_to date not null,
  base int not null, rate numeric not null, amount int not null, created_at timestamptz default now());
create table if not exists reminders (id serial primary key, party_id int not null, date date not null, channel text not null, amount int not null, email text, created_at timestamptz default now());
create table if not exists bank_settings (id int primary key default 1, base_rate numeric not null default 2.15);
alter table parties add column if not exists email text;
`;

const ready = new WeakSet<object>();
export async function ensureBanking(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(BANK_DDL);
  await pg.query("insert into bank_settings (id) values (1) on conflict do nothing");
  if (!(await pg.query("select 1 from bank_accounts where code='503'")).rows.length) {
    const iban = (await pg.query<{ iban: string }>("select iban from settings limit 1")).rows[0]?.iban ?? "";
    await pg.query("insert into bank_accounts (code, name, iban) values ('503', 'Основна сметка', $1) on conflict do nothing", [iban]);
  }
  ready.add(pg);
}

export type BankAccount = { code: string; name: string; iban: string; currency: string; active: boolean; balance: number };
export async function listBankAccounts(all = false): Promise<BankAccount[]> {
  const pg = await db();
  await ensureBanking(pg);
  return (await pg.query<BankAccount>(`
    select b.code, b.name, b.iban, b.currency, b.active,
      coalesce((select sum(debit-credit) from journal_lines l where l.account=b.code),0)::int balance
    from bank_accounts b ${all ? "" : "where b.active"} order by b.code`)).rows;
}

/** Следващ свободен код на подсметка: 5031, 5032… (евро) или 5041… (валута). */
export async function nextBankCode(t: Q, currency: string) {
  const base = currency === "EUR" ? "503" : "504";
  const used = (await t.query<{ code: string }>("select code from accounts where code like $1", [base + "%"])).rows.map((r) => r.code);
  for (let i = 1; i < 100; i++) if (!used.includes(base + i)) return base + i;
  throw new Error("Няма свободен номер на сметка.");
}

/** Законна лихва за забава: основен лихвен процент + 10 пункта годишно, ден по ден (база 360 дни). */
export const LEGAL_MARGIN = 10;
export function lateInterest(amount: number, rate: number, from: string, to: string) {
  const days = Math.max(0, Math.round((new Date(to + "T00:00:00Z").getTime() - new Date(from + "T00:00:00Z").getTime()) / 864e5));
  return { days, amount: Math.round((amount * rate * days) / 36000) };
}
const nextDay = (d: string) => new Date(new Date(d + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10);

export type Overdue = InvoiceRow & { left: number; daysLate: number; interest: number; charged: number; chargedTo: string | null; party_id: number };
export async function overdueSales() {
  const pg = await db();
  await ensureBanking(pg);
  const base = Number((await pg.query<{ base_rate: string }>("select base_rate::text from bank_settings where id=1")).rows[0].base_rate);
  const rate = base + LEGAL_MARGIN;
  const inv = (await listInvoices("out")).filter((i) => i.status === "overdue" && i.doc_type !== "credit");
  const pids = new Map((await pg.query<{ id: number; party_id: number }>("select id, party_id from invoices where kind='out'")).rows.map((r) => [r.id, r.party_id]));
  const ch = (await pg.query<{ invoice_id: number; s: number; to: string }>("select invoice_id, sum(amount)::int s, max(date_to)::text \"to\" from interest_charges group by invoice_id")).rows;
  const list: Overdue[] = inv.map((i) => {
    const left = i.net + i.vat - i.paid;
    const c = ch.find((x) => x.invoice_id === i.id);
    const from = c?.to ? c.to : i.due; // лихвата тече от деня след падежа или след последното начисляване
    const li = lateInterest(left, rate, from, NOW.date);
    return { ...i, left, party_id: pids.get(i.id)!, daysLate: lateInterest(0, 0, i.due, NOW.date).days, interest: li.amount, charged: c?.s ?? 0, chargedTo: c?.to ?? null };
  });
  return { list, base, rate };
}

export async function debtors() {
  const pg = await db();
  const { list, rate, base } = await overdueSales();
  const parties = (await pg.query<{ id: number; name: string; eik: string | null; email: string | null }>("select id, name, eik, email from parties")).rows;
  const rem = (await pg.query<{ party_id: number; date: string; n: number }>("select party_id, max(date)::text date, count(*)::int n from reminders group by party_id")).rows;
  const groups = new Map<number, Overdue[]>();
  for (const o of list) groups.set(o.party_id, [...(groups.get(o.party_id) ?? []), o]);
  const out = [...groups].map(([pid, invs]) => {
    const p = parties.find((x) => x.id === pid)!;
    const r = rem.find((x) => x.party_id === pid);
    return { party: p, invoices: invs, total: invs.reduce((s, i) => s + i.left, 0), interest: invs.reduce((s, i) => s + i.interest, 0), maxLate: Math.max(...invs.map((i) => i.daysLate)), lastReminder: r?.date ?? null, reminders: r?.n ?? 0 };
  }).sort((a, b) => b.total - a.total);
  return { list: out, rate, base };
}

/** Отворени фактури на контрагент (продажби и покупки) – кандидати за прихващане. */
export async function offsetCandidates() {
  const all = (await listInvoices()).filter((i) => i.status !== "paid" && i.doc_type !== "credit");
  const pg = await db();
  const pids = new Map((await pg.query<{ id: number; party_id: number }>("select id, party_id from invoices")).rows.map((r) => [r.id, r.party_id]));
  return all.map((i) => ({ ...i, party_id: pids.get(i.id)!, left: i.net + i.vat - i.paid }));
}

export async function listOffsets() {
  const pg = await db();
  await ensureBanking(pg);
  return (await pg.query<{ id: number; date: string; amount: number; note: string | null; third_party: string | null; out_number: string; out_party: string; in_number: string; in_party: string }>(`
    select o.id, o.date::text, o.amount, o.note, o.third_party, a.number out_number, pa.name out_party, b.number in_number, pb.name in_party
    from offsets o join invoices a on a.id=o.out_invoice_id join parties pa on pa.id=a.party_id
    join invoices b on b.id=o.in_invoice_id join parties pb on pb.id=b.party_id order by o.date desc, o.id desc`)).rows;
}

export { nextDay };
