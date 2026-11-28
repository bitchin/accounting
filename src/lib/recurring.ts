// Повтарящи се записи и фактури по график (всеки месец на определено число)
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { createInvoice, nextDocNumber, post, vatLocked } from "./db";
import { addDaysIso } from "./format";
import type { LineIn } from "./invoice-lines";

type Q = PGlite | Transaction;

export const REC_DDL = `
create table if not exists journal_schedules (id serial primary key, template_id int not null references journal_templates(id) on delete cascade,
  day int not null default 1, start_date date not null, end_date date, amount int, note text not null default '', active boolean not null default true, created_at timestamptz default now());
create table if not exists invoice_schedules (id serial primary key, invoice_id int not null references invoices(id) on delete cascade,
  day int not null default 1, start_date date not null, end_date date, due_days int not null default 14, active boolean not null default true, created_at timestamptz default now());
create table if not exists recurring_runs (kind text not null, schedule_id int not null, date date not null, ref_id int, created_at timestamptz default now(), primary key (kind, schedule_id, date));
`;
const ready = new WeakSet<object>();
export async function ensureRecurring(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(REC_DDL);
  ready.add(pg);
}

export type TplLine = { account: string; debit: number; credit: number };

/** Датите по графика от start до today (вкл.): всеки месец на day-то число (или последния ден, ако месецът е по-къс). */
export function scheduleDates(day: number, start: string, end: string | null, today: string) {
  const out: string[] = [];
  let y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const limit = end && end < today ? end : today;
  for (let i = 0; i < 600; i++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const d = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(Math.max(1, day), last)).padStart(2, "0")}`;
    if (d > limit) break;
    if (d >= start) out.push(d);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Мащабира редовете на шаблона към нова обща сума (дебит = кредит = amount), без да разваля баланса. */
export function scaleLines(lines: TplLine[], amount: number): [string, number, number][] {
  const total = lines.reduce((s, l) => s + l.debit, 0);
  if (!amount || !total || amount === total) return lines.map((l) => [l.account, l.debit, l.credit]);
  const out: [string, number, number][] = lines.map((l) => [l.account, Math.round((l.debit * amount) / total), Math.round((l.credit * amount) / total)]);
  const fix = (col: 1 | 2) => {
    const idx = out.map((r, i) => (r[col] > 0 ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    const diff = amount - idx.reduce((s, i) => s + out[i][col], 0);
    const big = idx.reduce((a, b) => (out[b][col] > out[a][col] ? b : a));
    out[big][col] += diff;
  };
  fix(1); fix(2);
  return out;
}

export type JSched = { id: number; template_id: number; name: string; description: string; lines: TplLine[]; day: number; start_date: string; end_date: string | null; amount: number | null; note: string; active: boolean };
export type ISched = { id: number; invoice_id: number; number: string; party: string; description: string; total: number; day: number; start_date: string; end_date: string | null; due_days: number; active: boolean };
export type DueItem = { kind: "journal" | "invoice"; id: number; date: string; label: string; amount: number };

export async function listSchedules(pg: Q) {
  await ensureRecurring(pg);
  const js = (await pg.query<JSched>(`select s.id, s.template_id, t.name, t.description, t.lines, s.day, s.start_date::text, s.end_date::text, s.amount, s.note, s.active
    from journal_schedules s join journal_templates t on t.id=s.template_id order by s.id`)).rows;
  const is = (await pg.query<ISched>(`select s.id, s.invoice_id, i.number, p.name party, i.description, (i.net+i.vat)::int total, s.day, s.start_date::text, s.end_date::text, s.due_days, s.active
    from invoice_schedules s join invoices i on i.id=s.invoice_id join parties p on p.id=i.party_id order by s.id`)).rows;
  return { js, is };
}

/** Всички дължими (неосчетоводени) дати по активните графици до днес. */
export async function dueItems(pg: Q, today: string): Promise<DueItem[]> {
  const { js, is } = await listSchedules(pg);
  const runs = new Set((await pg.query<{ k: string }>("select kind || ':' || schedule_id || ':' || date::text k from recurring_runs")).rows.map((r) => r.k));
  const out: DueItem[] = [];
  for (const s of js.filter((s) => s.active))
    for (const d of scheduleDates(s.day, s.start_date, s.end_date, today))
      if (!runs.has(`journal:${s.id}:${d}`)) out.push({ kind: "journal", id: s.id, date: d, label: s.note || s.name, amount: s.amount ?? s.lines.reduce((t, l) => t + l.debit, 0) });
  for (const s of is.filter((s) => s.active))
    for (const d of scheduleDates(s.day, s.start_date, s.end_date, today))
      if (!runs.has(`invoice:${s.id}:${d}`)) out.push({ kind: "invoice", id: s.id, date: d, label: `Фактура към ${s.party}: ${s.description}`, amount: s.total });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Осчетоводява един дължим запис. Връща id на записа/фактурата. */
export async function runOne(t: Transaction, item: { kind: "journal" | "invoice"; id: number; date: string }) {
  await ensureRecurring(t);
  const done = (await t.query("select 1 from recurring_runs where kind=$1 and schedule_id=$2 and date=$3", [item.kind, item.id, item.date])).rows.length;
  if (done) return 0;
  let ref = 0;
  if (item.kind === "journal") {
    const s = (await t.query<{ description: string; lines: TplLine[]; amount: number | null; note: string; name: string }>(
      "select t.description, t.lines, s.amount, s.note, t.name from journal_schedules s join journal_templates t on t.id=s.template_id where s.id=$1", [item.id])).rows[0];
    if (!s) throw new Error("Графикът не съществува.");
    const lines = scaleLines(s.lines, s.amount ?? 0);
    if (lines.some((l) => l[0].startsWith("453")) && await vatLocked(t, item.date)) throw new Error("Месецът е приключен по ДДС, а записът засяга сметки 453.");
    const mm = `${item.date.slice(5, 7)}.${item.date.slice(0, 4)}`;
    await post(t, item.date, "manual", null, `${s.note || s.description || s.name} (${mm})`, lines);
    ref = (await t.query<{ id: number }>("select max(id) id from journal where doc_type='manual'")).rows[0].id;
    await t.query("update journal set doc_id=id where id=$1", [ref]);
  } else {
    const s = (await t.query<{ invoice_id: number; due_days: number }>("select invoice_id, due_days from invoice_schedules where id=$1", [item.id])).rows[0];
    if (!s) throw new Error("Графикът не съществува.");
    if (await vatLocked(t, item.date)) throw new Error("Месецът е приключен по ДДС.");
    ref = await copyInvoice(t, s.invoice_id, item.date, s.due_days);
  }
  await t.query("insert into recurring_runs (kind, schedule_id, date, ref_id) values ($1,$2,$3,$4)", [item.kind, item.id, item.date, ref]);
  return ref;
}

/** Копие на издадена фактура с нов номер и дата (цени в евро от оригинала). */
export async function copyInvoice(t: Transaction | Q, invoiceId: number, date: string, dueDays: number) {
  const inv = (await t.query<{ kind: "out" | "in"; party_id: number; description: string; category: string; doc_type: string }>(
    "select kind, party_id, description, category, doc_type from invoices where id=$1", [invoiceId])).rows[0];
  if (!inv) throw new Error("Фактурата-образец липсва.");
  if (inv.kind !== "out" || inv.doc_type !== "invoice") throw new Error("Повтаря се само издадена фактура (не известие).");
  const lines = (await t.query<LineIn>("select description, unit, qty::float qty, price, vat_rate, vat_reason, category from invoice_lines where invoice_id=$1 order by pos", [invoiceId])).rows;
  const number = await nextDocNumber(t);
  return createInvoice(t, { kind: "out", number, partyId: inv.party_id, date, due: addDaysIso(date, dueDays), description: inv.description, category: inv.category, lines });
}
