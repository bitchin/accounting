// Данък върху разходите (чл. 204 ЗКПО), авансови вноски по ЗКПО (чл. 83), дивиденти (чл. 38 ЗДДФЛ / чл. 194 ЗКПО), разпределение на резултата
import type { PGlite, Transaction } from "@electric-sql/pglite";

type Q = PGlite | Transaction;

export const TAX_DDL = `
create table if not exists expense_tax (id serial primary key, date date not null, kind text not null, base int not null, description text not null, created_at timestamptz default now());
create table if not exists dividends (id serial primary key, date date not null, name text not null, egn text, kind text not null default 'person', gross int not null, tax int not null, created_at timestamptz default now());
create table if not exists zkpo_advance (year int primary key, expected int not null, mode text not null);
`;
const ready = new WeakSet<object>();
export async function ensureTaxes(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(TAX_DDL);
  ready.add(pg);
}

export const EXP_TAX_KINDS = {
  representation: "Представителни разходи (чл. 204, т. 1)",
  social: "Социални разходи в натура (чл. 204, т. 2)",
  vehicle: "Автомобили за управленска дейност (чл. 204, т. 3)",
} as const;
export const EXP_TAX_RATE = 10; // %

export const DIV_KINDS = {
  person: { label: "Физическо лице, местно или от ЕС", rate: 5 },
  foreign: { label: "Физическо лице извън ЕС", rate: 5 },
  company_bg: { label: "Българско дружество", rate: 0 },
  company_eu: { label: "Дружество от ЕС (Директива 2011/96)", rate: 0 },
} as const;
export type DivKind = keyof typeof DIV_KINDS;

// Прагове в евро (300 000 лв. и 3 000 000 лв.)
export const ADVANCE_NONE_UNDER = 15338756;
export const ADVANCE_MONTHLY_OVER = 153387564;

/** График на авансовите вноски. Тримесечни: до 15 април, 15 юли и 15 октомври; месечни: до 15-о число април–декември, плюс януари–март до 15 април. */
export function advanceSchedule(year: number, mode: "quarterly" | "monthly", expected: number) {
  if (mode === "quarterly") {
    const q = Math.round(expected / 4);
    return [["I тримесечие", `${year}-04-15`, q], ["II тримесечие", `${year}-07-15`, q], ["III тримесечие", `${year}-10-15`, q]] as [string, string, number][];
  }
  const mo = Math.round(expected / 12);
  const MN = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
  return MN.map((n, i) => [n, i < 3 ? `${year}-04-15` : `${year}-${String(i + 1).padStart(2, "0")}-15`, mo] as [string, string, number]);
}

export async function taxesData(pg: Q, y: number) {
  await ensureTaxes(pg);
  const exp = (await pg.query<{ id: number; date: string; kind: keyof typeof EXP_TAX_KINDS; base: number; description: string }>(
    "select id, date::text, kind, base, description from expense_tax where extract(year from date)=$1 order by date", [y])).rows;
  const divs = (await pg.query<{ id: number; date: string; name: string; egn: string | null; kind: DivKind; gross: number; tax: number }>(
    "select id, date::text, name, egn, kind, gross, tax from dividends where extract(year from date)=$1 order by date", [y])).rows;
  const sumAcc = async (acc: string, from: string, to: string, sign: 1 | -1 = 1, docType?: string) =>
    Number((await pg.query<{ s: number }>(`select coalesce(sum(l.debit-l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account=$1 and j.date between $2 and $3${docType ? " and j.doc_type=$4" : ""}`,
      docType ? [acc, from, to, docType] : [acc, from, to])).rows[0].s) * sign;
  const py = y - 1;
  const priorRevenue = Number((await pg.query<{ s: number }>("select coalesce(sum(l.credit-l.debit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account like '70%' and j.doc_type<>'yearclose' and j.date between $1 and $2", [`${py}-01-01`, `${py}-12-31`])).rows[0].s);
  const priorTax = Number((await pg.query<{ s: number }>("select coalesce(sum(l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='4541' and j.doc_type='yearclose' and j.doc_id=$1", [py])).rows[0].s);
  const adv = (await pg.query<{ expected: number; mode: string }>("select expected, mode from zkpo_advance where year=$1", [y])).rows[0];
  // платени авансови вноски: плащания по банка/каса към 4541 през годината (без плащането на годишния данък до 31 март)
  const advPaid = Number((await pg.query<{ s: number }>("select coalesce(sum(amount),0)::int s from payments where counter_account='4541' and direction='out' and date between $1 and $2", [`${y}-04-01`, `${y}-12-31`])).rows[0].s);
  const autoMode: "none" | "quarterly" | "monthly" = priorRevenue <= ADVANCE_NONE_UNDER ? "none" : priorRevenue > ADVANCE_MONTHLY_OVER ? "monthly" : "quarterly";
  const mode = (adv?.mode as typeof autoMode) ?? autoMode;
  const expected = adv?.expected ?? priorTax;
  // резултат от минали години за разпределение
  const r123 = -(await sumAcc("123", "1900-01-01", `${y}-12-31`));
  const retained = -(await sumAcc("122", "1900-01-01", `${y}-12-31`));
  const loss = await sumAcc("121", "1900-01-01", `${y}-12-31`);
  const priorClosed = (await pg.query("select 1 from journal where doc_type='yearclose' and doc_id=$1", [py])).rows.length > 0;
  const allocated = (await pg.query("select 1 from journal where doc_type='allocate' and doc_id=$1", [py])).rows.length > 0;
  const expTaxPaid = Number((await pg.query<{ s: number }>("select coalesce(sum(amount),0)::int s from payments where counter_account='4543' and direction='out' and date between $1 and $2", [`${y + 1}-01-01`, `${y + 1}-03-31`])).rows[0].s);
  return { exp, divs, priorRevenue, priorTax, mode, autoMode, expected, advPaid, r123, retained, loss, priorClosed, allocated, expTaxPaid, py };
}
