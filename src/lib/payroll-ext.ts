// Разширения на ТРЗ: видове договори, свои начисления/удръжки, корекции за минал период, щатно разписание, самоосигуряващи се.
// Без "server-only", за да се ползва от db.ts и от проверочни скриптове.
import type { PGlite } from "@electric-sql/pglite";
import { computeMonth, DEFAULT_YEAR_RATES, RATES, ratesFor, type CorrDelta, type EmpIn, type LeaveIn, type MonthLine, type MonthOpts, type PayItem, type YearRates } from "./payroll";

type Q = Pick<PGlite, "query">;

export const PAYROLL_EXT_DDL = `
alter table employees add column if not exists nkpd text;
alter table employees add column if not exists telk_from date;
alter table employees add column if not exists telk_to date;
alter table employees add column if not exists contract_type text not null default 'labour';
alter table employees add column if not exists position_id int;
create table if not exists pay_item_types (id serial primary key, name text not null, kind text not null default 'earning',
  taxable boolean not null default true, insurable boolean not null default true, in_kind boolean not null default false,
  exempt_limit int not null default 0, default_amount int not null default 0, active boolean not null default true);
alter table pay_items add column if not exists type_id int;
alter table pay_items add column if not exists taxable boolean;
alter table pay_items add column if not exists insurable boolean;
alter table pay_items add column if not exists exempt int;
alter table pay_items add column if not exists in_kind boolean;
alter table pay_items add column if not exists tax_adj boolean;
alter table pay_items add column if not exists for_year int;
alter table pay_items add column if not exists for_month int;
create table if not exists positions (id serial primary key, name text not null, nkpd text, dept text, units numeric not null default 1,
  salary_min int not null default 0, salary_max int not null default 0);
create table if not exists self_insured (employee_id int not null references employees(id) on delete cascade, year int not null, month int not null,
  income int not null, ozm boolean not null default false, paid_on date, primary key (employee_id, year, month));
create table if not exists payroll_ext_settings (id int primary key default 1, self_min int not null default 62020);
alter table payroll_ext_settings add column if not exists tzpb numeric not null default 0.004;
create table if not exists payroll_rates (year int primary key, data jsonb not null, updated_at timestamptz default now(), updated_by text);
create table if not exists salary_history (employee_id int not null references employees(id) on delete cascade, valid_from date not null, gross int not null,
  created_at timestamptz default now(), primary key (employee_id, valid_from));
create table if not exists payroll_lines (year int not null, month int not null, employee_id int not null, line jsonb not null, legacy boolean not null default false,
  created_at timestamptz default now(), primary key (year, month, employee_id));
`;

/**
 * Примерни видове. Ваучерите за храна: до 102,26 € на месец (200 лв.) не са облагаем и осигурителен доход (чл. 24, ал. 2, т. 11
 * ЗДДФЛ и ЗБДОО за годината). ЛИМИТЪТ Е ЗА ПРОВЕРКА за всяка година; над него сумата е облагаема и осигурителна.
 */
const DEFAULT_TYPES: [string, string, boolean, boolean, boolean, number][] = [
  ["Ваучери за храна", "earning", true, true, true, 10226],
  ["Социални придобивки (необлагаеми)", "earning", false, false, true, 0],
  ["Премия", "earning", true, true, false, 0],
  ["Командировъчни над нормата", "earning", true, false, false, 0],
  ["Удръжка по запор", "deduction", true, true, false, 0],
  ["Вноска за допълнително пенсионно осигуряване", "deduction", true, true, false, 0],
];

const ready = new WeakSet<object>();
export async function ensurePayrollExt(pg: Q) {
  if (ready.has(pg)) return;
  for (const st of PAYROLL_EXT_DDL.split(";").map((x) => x.trim()).filter(Boolean)) await pg.query(st);
  await pg.query("insert into payroll_ext_settings (id) values (1) on conflict do nothing");
  if (!(await pg.query("select 1 from pay_item_types limit 1")).rows.length)
    for (const t of DEFAULT_TYPES)
      await pg.query("insert into pay_item_types (name, kind, taxable, insurable, in_kind, exempt_limit) values ($1,$2,$3,$4,$5,$6)", t);
  ready.add(pg);
}

export type PayItemType = { id: number; name: string; kind: "earning" | "deduction"; taxable: boolean; insurable: boolean; in_kind: boolean; exempt_limit: number; default_amount: number; active: boolean };
export async function payItemTypes(pg: Q, all = false): Promise<PayItemType[]> {
  await ensurePayrollExt(pg);
  return (await pg.query<PayItemType>(`select * from pay_item_types ${all ? "" : "where active"} order by kind, name`)).rows;
}

const ITEM_COLS = "id, employee_id, year, month, kind, amount, note, payment_id, type_id, taxable, insurable, exempt, in_kind, tax_adj, for_year, for_month";
const EMP_COLS = "id, name, egn, gross, start_date::text, end_date::text, prior_months, class_pct::float class_pct, contract_type, nkpd, hours, telk_from::text, telk_to::text";
const CONTRIB = ["empDoo", "empDzpo", "empZo", "erDoo", "erTzpb", "erDzpo", "erZo"] as const;

/** Вноските за месец F с дадени начисления (корекциите за F се смятат като обикновени начисления на F). */
function contribFor(emps: EmpIn[], leaves: LeaveIn[], fy: number, fm: number, items: PayItem[], empId: number, opts: MonthOpts) {
  const l = computeMonth(emps.filter((e) => e.id === empId), leaves, fy, fm, items.map((i) => ({ ...i, year: fy, month: fm, for_year: null, for_month: null, corr: null })), opts)[0];
  return Object.fromEntries(CONTRIB.map((k) => [k, l?.[k] ?? 0])) as Record<(typeof CONTRIB)[number], number>;
}

/**
 * Всичко нужно за computeMonth за месеца. За корекциите за минал месец изчислява разликата във вноските за онзи месец
 * (с тавана на осигурителния доход), за да се платят заедно с текущите заплати.
 */
export async function loadPayrollInputs(pg: Q, y: number, m: number) {
  await ensurePayrollExt(pg);
  const overrides = await rateOverrides(pg);
  const { tzpb } = (await pg.query<{ tzpb: number }>("select tzpb::float tzpb from payroll_ext_settings where id=1")).rows[0] ?? { tzpb: 0.004 };
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const emps = await withSalaryHistory(pg, (await pg.query<EmpIn>(`select ${EMP_COLS} from employees`)).rows, last);
  const opts: MonthOpts = { rates: ratesFor(y, overrides, m), tzpb, avgDaily: await avgDailyBefore(pg, y, m) };
  const optsFor = (fy: number, fm: number): MonthOpts => ({ ...opts, rates: ratesFor(fy, overrides, fm), avgDaily: undefined });
  const leaves = (await pg.query<LeaveIn>("select employee_id, kind, date_from::text, date_to::text, sick_reason from leaves")).rows;
  const items = (await pg.query<PayItem>(`select ${ITEM_COLS} from pay_items where year=$1 and month=$2 order by id`, [y, m])).rows;
  const corr = items.filter((i) => i.kind === "bonus" && i.for_year && i.for_month && (i.for_year !== y || i.for_month !== m));
  const groups = new Map<string, PayItem[]>();
  for (const c of corr) { const k = `${c.employee_id}:${c.for_year}:${c.for_month}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
  for (const [k, list] of groups) {
    const [empId, fy, fm] = k.split(":").map(Number);
    const own = (await pg.query<PayItem>(`select ${ITEM_COLS} from pay_items where year=$1 and month=$2 and employee_id=$3 and (for_year is null or (for_year=$1 and for_month=$2))`, [fy, fm, empId])).rows;
    // по-рано изплатени корекции за същия месец
    const before = (await pg.query<PayItem>(`select ${ITEM_COLS} from pay_items where employee_id=$1 and for_year=$2 and for_month=$3 and kind='bonus' and (year*100+month) < $4 and (year<>$2 or month<>$3)`, [empId, fy, fm, y * 100 + m])).rows;
    // вноските за онзи месец: със заплатата, валидна тогава, и ставките на онази година
    const fEmps = await withSalaryHistory(pg, emps, new Date(Date.UTC(fy, fm, 0)).toISOString().slice(0, 10));
    const a = contribFor(fEmps, leaves, fy, fm, [...own, ...before], empId, optsFor(fy, fm));
    const b = contribFor(fEmps, leaves, fy, fm, [...own, ...before, ...list.map((i) => ({ ...i, for_year: null, for_month: null }))], empId, optsFor(fy, fm));
    const delta: CorrDelta = Object.fromEntries(CONTRIB.map((c) => [c, b[c] - a[c]]));
    list[0].corr = delta; // цялата разлика върху първото начисление от групата
  }
  return { emps, leaves, items, opts };
}

// ---------- Ставки по години (промени, записани от счетоводителя) ----------
export async function rateOverrides(pg: Q): Promise<Record<number, YearRates>> {
  await ensurePayrollExt(pg);
  const rows = (await pg.query<{ year: number; data: YearRates }>("select year, data from payroll_rates")).rows;
  const o = Object.fromEntries(rows.map((r) => [r.year, { ...r.data, year: r.year }]));
  return o;
}
/** Всички години за екрана: вградените плюс записаните. */
export async function allYearRates(pg: Q) {
  const o = await rateOverrides(pg);
  const years = [...new Set([...Object.keys(DEFAULT_YEAR_RATES), ...Object.keys(o)].map(Number))].sort((a, b) => b - a);
  return years.map((y) => ({ rates: ratesFor(y, o), custom: !!o[y] }));
}

// ---------- История на заплатата ----------
export type SalaryRow = { valid_from: string; gross: number };
export async function salaryHistory(pg: Q, empId: number): Promise<SalaryRow[]> {
  await ensurePayrollExt(pg);
  return (await pg.query<SalaryRow>("select valid_from::text, gross from salary_history where employee_id=$1 order by valid_from desc", [empId])).rows;
}
/** Заплатата по договор, валидна към дата (последният запис с начало до тази дата). Без история: текущата. */
export async function withSalaryHistory(pg: Q, emps: EmpIn[], date: string): Promise<EmpIn[]> {
  const rows = (await pg.query<{ employee_id: number; gross: number }>(
    "select distinct on (employee_id) employee_id, gross from salary_history where valid_from <= $1 order by employee_id, valid_from desc", [date])).rows;
  const map = new Map(rows.map((r) => [r.employee_id, r.gross]));
  return emps.map((e) => (map.has(e.id) ? { ...e, gross: map.get(e.id)! } : e));
}

// ---------- Среднодневно възнаграждение за платения отпуск (чл. 177 КТ) ----------
/** За всеки служител: последният одобрен месец преди (y, m) с поне 10 отработени дни. Брутото за месеца / платените дни. */
export async function avgDailyBefore(pg: Q, y: number, m: number): Promise<Map<number, number>> {
  const rows = (await pg.query<{ employee_id: number; line: MonthLine }>(
    `select distinct on (employee_id) employee_id, line from payroll_lines
     where (year*100+month) < $1 and (line->>'worked')::int >= 10 order by employee_id, year desc, month desc`, [y * 100 + m])).rows;
  const out = new Map<number, number>();
  for (const { employee_id, line } of rows) {
    const days = line.worked + line.paidLeave;
    if (days > 0) out.set(employee_id, (line.gross - (line.corrections ?? 0)) / days);
  }
  return out;
}

// ---------- Запазена ведомост ----------
/** Записва изчислената ведомост при одобряване. Отчетите и файловете за НАП за този месец четат оттук. */
export async function saveSnapshot(pg: Q, y: number, m: number, lines: MonthLine[], legacy = false) {
  await ensurePayrollExt(pg);
  await pg.query("delete from payroll_lines where year=$1 and month=$2", [y, m]);
  for (const l of lines) await pg.query("insert into payroll_lines (year, month, employee_id, line, legacy) values ($1,$2,$3,$4,$5)", [y, m, l.id, JSON.stringify(l), legacy]);
}
export async function deleteSnapshot(pg: Q, y: number, m: number) {
  await ensurePayrollExt(pg);
  await pg.query("delete from payroll_lines where year=$1 and month=$2", [y, m]);
}
export async function readSnapshot(pg: Q, y: number, m: number): Promise<{ lines: MonthLine[]; legacy: boolean } | null> {
  await ensurePayrollExt(pg);
  const rows = (await pg.query<{ line: MonthLine; legacy: boolean }>("select line, legacy from payroll_lines where year=$1 and month=$2 order by employee_id", [y, m])).rows;
  return rows.length ? { lines: rows.map((r) => r.line), legacy: rows.some((r) => r.legacy) } : null;
}

/**
 * Месеци, одобрени преди да има запазени ведомости: записват се веднъж, сметнати както тогава (ДОО за работодателя 10,52%,
 * без отделни ставки за родени преди 1960 г. и без средно възнаграждение за отпуска), за да съвпадат с осчетоводеното и подаденото.
 * Маркират се като „стари“, за да ги прегледа счетоводител.
 */
const LEGACY_STD = { employee: { doo: 0.0838, dzpo: 0.022, zo: 0.032 }, employer: { doo: 0.1052, tzpb: 0.004, dzpo: 0.028, zo: 0.048 } };
const migrated = new WeakSet<object>();
export async function snapshotOldApproved(pg: Q) {
  if (migrated.has(pg)) return;
  await ensurePayrollExt(pg);
  const months = (await pg.query<{ year: number; month: number }>(
    `select r.year, r.month from payroll_runs r where r.approved_at is not null
     and not exists (select 1 from payroll_lines l where l.year=r.year and l.month=r.month) order by 1, 2`)).rows;
  for (const { year, month } of months) {
    const inp = await loadPayrollInputs(pg, year, month);
    const base = inp.opts.rates ?? ratesFor(year);
    const legacy: YearRates = { ...base, std: LEGACY_STD, old: LEGACY_STD };
    const lines = computeMonth(inp.emps, inp.leaves, year, month, inp.items, { rates: legacy, tzpb: 0.004 });
    if (lines.length) await saveSnapshot(pg, year, month, lines, true);
  }
  migrated.add(pg);
}

/** Корекции, изплатени по-късно, за месец (y, m): по служител. */
export async function correctionsFor(pg: Q, y: number, m: number) {
  await ensurePayrollExt(pg);
  return (await pg.query<PayItem>(`select ${ITEM_COLS} from pay_items where for_year=$1 and for_month=$2 and kind='bonus' and (year<>$1 or month<>$2) order by id`, [y, m])).rows;
}

// ---------- Самоосигуряващи се ----------
/**
 * Ставки за самоосигуряващи се, родени след 1959 г. ПРЕДПОЛОЖЕНИЕ за проверка: пенсия 14,8% + ДЗПО 5% (общо 19,8%),
 * ЗО 8%, по желание ОЗМ 3,5%. Минималният доход е в настройките, максималният е като за заплатите.
 */
export const SELF_RATES = { pension: 0.148, dzpo: 0.05, zo: 0.08, ozm: 0.035 };
export function calcSelf(income: number, ozm: boolean, min: number) {
  const base = Math.max(min, Math.min(income, RATES.maxInsurable));
  const pension = Math.round(base * SELF_RATES.pension), dzpo = Math.round(base * SELF_RATES.dzpo), zo = Math.round(base * SELF_RATES.zo);
  const ozmAmt = ozm ? Math.round(base * SELF_RATES.ozm) : 0;
  return { base, pension, dzpo, zo, ozm: ozmAmt, doo: pension + ozmAmt, total: pension + dzpo + zo + ozmAmt };
}
export async function selfSettings(pg: Q) {
  await ensurePayrollExt(pg);
  return (await pg.query<{ self_min: number }>("select self_min from payroll_ext_settings where id=1")).rows[0];
}
export async function selfInsuredMonth(pg: Q, y: number, m: number) {
  await ensurePayrollExt(pg);
  const { self_min } = await selfSettings(pg);
  const first = `${y}-${String(m).padStart(2, "0")}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const people = (await pg.query<{ id: number; name: string; egn: string; income: number | null; ozm: boolean | null; paid_on: string | null }>(
    `select e.id, e.name, e.egn, s.income, s.ozm, s.paid_on::text from employees e left join self_insured s on s.employee_id=e.id and s.year=$1 and s.month=$2
     where e.contract_type='self' and e.start_date <= $4 and (e.end_date is null or e.end_date >= $3) order by e.name`, [y, m, first, last])).rows;
  return { min: self_min, people: people.map((p) => ({ ...p, saved: p.income !== null, x: calcSelf(p.income ?? self_min, !!p.ozm, self_min) })) };
}

// ---------- Щатно разписание ----------
export type Position = { id: number; name: string; nkpd: string | null; dept: string | null; units: number; salary_min: number; salary_max: number };
export async function positions(pg: Q) {
  await ensurePayrollExt(pg);
  return (await pg.query<Position>("select id, name, nkpd, dept, units::float units, salary_min, salary_max from positions order by coalesce(dept,''), name")).rows;
}

export async function empExtra(pg: Q) {
  await ensurePayrollExt(pg);
  return new Map((await pg.query<{ id: number; contract_type: string; position_id: number | null }>("select id, contract_type, position_id from employees")).rows.map((r) => [r.id, r]));
}
