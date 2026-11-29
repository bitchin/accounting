import "server-only";
import { db } from "./db";
import { ensureChart } from "./chart";

export const DOC_TYPES: Record<string, string> = {
  manual: "Ръчно контиране", storno: "Сторно", opening: "Начални салда", invoice: "Фактура", payment: "Плащане", payroll: "Заплати",
  vat_close: "Приключване на ДДС", depr: "Амортизация", asset: "Заведен актив", asset_out: "Отписан актив", asset_imp: "Подобрение на актив",
  civil: "Граждански договор", offset: "Прихващане", interest: "Лихва за забава", fxreval: "Валутна преоценка", stock: "Склад",
  allocate: "Разпределяне", exptax: "Данък върху разходите", dividend: "Дивидент", yearclose: "Годишно приключване",
};
export const docLabel = (t: string) => DOC_TYPES[t] ?? t;

export type Line = { account: string; debit: number; credit: number };
export type EntryRow = { id: number; date: string; doc_type: string; doc_id: number | null; doc_no: string | null; party_id: number | null; party: string | null; description: string; reverses_id: number | null; reversed_by: number | null; lines: (Line & { name: string })[] };

/** Сметките за избор във формите (без скритите подсметки). all = и скритите. */
export async function accounts(all = false) {
  const pg = await db();
  await ensureChart(pg);
  return (await pg.query<{ code: string; name: string; type: string }>(`select code, name, type from accounts${all ? "" : " where active"} order by code`)).rows;
}

/** Хронологичен регистър: записи за периода (по дата, възходящо). */
export async function chronological(from: string, to: string, docType?: string, limit = 500): Promise<EntryRow[]> {
  const pg = await db();
  const args: unknown[] = [from, to];
  let where = "j.date between $1 and $2";
  if (docType) { args.push(docType); where += ` and j.doc_type=$${args.length}`; }
  args.push(limit);
  const { rows: entries } = await pg.query<Omit<EntryRow, "lines">>(`
    select j.id, j.date::text, j.doc_type, j.doc_id, j.doc_no, j.party_id, p.name party, j.description, j.reverses_id,
      (select min(r.id) from journal r where r.reverses_id=j.id) reversed_by
    from journal j left join parties p on p.id=j.party_id where ${where} order by j.date, j.id limit $${args.length}`, args);
  return withLines(entries);
}

async function withLines(entries: Omit<EntryRow, "lines">[]): Promise<EntryRow[]> {
  if (!entries.length) return [];
  const pg = await db();
  const { rows: lines } = await pg.query<Line & { entry_id: number; name: string }>(
    "select l.entry_id, l.account, a.name, l.debit, l.credit from journal_lines l join accounts a on a.code=l.account where l.entry_id = any($1::int[]) order by (l.debit <> 0) desc, l.id", [entries.map((e) => e.id)]);
  return entries.map((e) => ({ ...e, lines: lines.filter((l) => l.entry_id === e.id) }));
}

export async function getEntry(id: number): Promise<EntryRow | null> {
  const pg = await db();
  const { rows } = await pg.query<Omit<EntryRow, "lines">>(`
    select j.id, j.date::text, j.doc_type, j.doc_id, j.doc_no, j.party_id, p.name party, j.description, j.reverses_id,
      (select min(r.id) from journal r where r.reverses_id=j.id) reversed_by
    from journal j left join parties p on p.id=j.party_id where j.id=$1`, [id]);
  return rows[0] ? (await withLines(rows))[0] : null;
}

/** Оборотна ведомост за период: начално салдо, обороти, крайно салдо. */
export async function trialBalancePeriod(from: string, to: string) {
  const pg = await db();
  return (await pg.query<{ code: string; name: string; type: string; open: number; debit: number; credit: number }>(`
    select a.code, a.name, a.type,
      coalesce(sum(case when j.date < $1 then l.debit - l.credit end),0)::int open,
      coalesce(sum(case when j.date between $1 and $2 then l.debit end),0)::int debit,
      coalesce(sum(case when j.date between $1 and $2 then l.credit end),0)::int credit
    from accounts a left join journal_lines l on l.account=a.code left join journal j on j.id=l.entry_id
    group by 1,2,3 order by 1`, [from, to])).rows;
}

/** Главна книга (аналитичен регистър) за сметка: начално салдо и движения с текущо салдо. */
export async function accountCard(code: string, from: string, to: string, partyId?: number) {
  const pg = await db();
  const acc = (await pg.query<{ code: string; name: string; type: string }>("select code, name, type from accounts where code=$1", [code])).rows[0];
  if (!acc) return null;
  const pf = partyId ? " and l.party_id=$3" : "";
  const open = Number((await pg.query<{ s: number }>(
    `select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account=$1 and j.date < $2${pf}`, partyId ? [code, from, partyId] : [code, from])).rows[0].s);
  const { rows } = await pg.query<{ entry_id: number; date: string; doc_type: string; doc_no: string | null; description: string; debit: number; credit: number; other: string | null; party: string | null; qty: string | null; currency: string | null }>(`
    select j.id entry_id, j.date::text, j.doc_type, j.doc_no, j.description, l.debit, l.credit, p.name party, l.qty::text qty, l.currency,
      (select string_agg(distinct o.account, ', ') from journal_lines o where o.entry_id=j.id and o.account<>$1 and (case when l.debit>0 then o.credit>0 else o.debit>0 end)) other
    from journal_lines l join journal j on j.id=l.entry_id left join parties p on p.id=l.party_id
    where l.account=$1 and j.date between $2 and $3${partyId ? " and l.party_id=$4" : ""} order by j.date, j.id, l.id`, partyId ? [code, from, to, partyId] : [code, from, to]);
  // разбивка по контрагенти (аналитична сметка): начално салдо, обороти и крайно салдо за всеки
  const byParty = partyId ? [] : (await pg.query<{ id: number | null; name: string | null; open: number; debit: number; credit: number }>(`
    select l.party_id id, p.name, coalesce(sum(case when j.date < $2 then l.debit-l.credit end),0)::int open,
      coalesce(sum(case when j.date between $2 and $3 then l.debit end),0)::int debit, coalesce(sum(case when j.date between $2 and $3 then l.credit end),0)::int credit
    from journal_lines l join journal j on j.id=l.entry_id left join parties p on p.id=l.party_id
    where l.account=$1 and j.date <= $3 group by 1,2 having l.party_id is not null order by p.name`, [code, from, to])).rows.filter((r) => r.open || r.debit || r.credit);
  let run = open;
  const moves = rows.map((r) => { run += r.debit - r.credit; return { ...r, balance: run }; });
  return { acc, open, moves, byParty, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0), close: run };
}

/** Справка по партньор: фактури, платено, остатък към дата. */
export async function partyStatement(partyId: number, asOf: string) {
  const pg = await db();
  const party = (await pg.query<{ id: number; name: string; eik: string | null; vat_no: string | null; country: string }>("select id, name, eik, vat_no, country from parties where id=$1", [partyId])).rows[0];
  if (!party) return null;
  const { rows: invoices } = await pg.query<{ id: number; kind: "out" | "in"; number: string; date: string; due: string; description: string; total: number; paid: number }>(`
    select i.id, i.kind, i.number, i.date::text, i.due::text, i.description, (i.net+i.vat)::int total,
      (coalesce((select sum(amount) from payments pm where pm.invoice_id=i.id and pm.date <= $2),0)
        + coalesce((select sum(o.amount) from offsets o where (o.out_invoice_id=i.id or o.in_invoice_id=i.id) and o.date <= $2),0))::int paid
    from invoices i where i.party_id=$1 and i.date <= $2 and i.annulled_at is null order by i.date, i.id`, [partyId, asOf]);
  const sum = (k: "out" | "in") => invoices.filter((i) => i.kind === k).reduce((s, i) => s + i.total - i.paid, 0);
  return { party, invoices, receivable: sum("out"), payable: sum("in") };
}

export async function templates() {
  const pg = await db();
  return (await pg.query<{ id: number; name: string; description: string; lines: Line[] }>("select id, name, description, lines from journal_templates order by name")).rows;
}

/** Текущите начални салда (сбор от всички записи тип „opening“). */
export async function openingBalances() {
  const pg = await db();
  const date = (await pg.query<{ d: string | null }>("select min(date)::text d from journal where doc_type='opening'")).rows[0].d;
  const { rows } = await pg.query<{ account: string; s: number }>(
    "select l.account, sum(l.debit-l.credit)::int s from journal_lines l join journal j on j.id=l.entry_id where j.doc_type='opening' group by 1 having sum(l.debit-l.credit)<>0 order by 1");
  return { date, rows };
}
