// Табел (присъствена форма), смени, сумирано работно време, извънреден и нощен труд
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { holidays, isWorkday, seniorityYears, type EmpIn, type LeaveIn } from "./payroll";

type Q = PGlite | Transaction;

export const TS_DDL = `
alter table employees add column if not exists email text;
alter table employees add column if not exists work_mode text not null default 'normal';
alter table employees add column if not exists summed_months int not null default 3;
create table if not exists timesheet (employee_id int not null references employees(id) on delete cascade, date date not null,
  hours numeric not null default 0, night numeric not null default 0, primary key (employee_id, date));
create table if not exists shifts (id serial primary key, name text not null, start_at text not null, end_at text not null, hours numeric not null);
create table if not exists ts_settings (id int primary key default 1, night_rate int not null default 8, ot_weekday int not null default 50,
  ot_weekend int not null default 75, ot_holiday int not null default 100);
create table if not exists payslip_sent (employee_id int not null, year int not null, month int not null, sent_at timestamptz default now(), primary key (employee_id, year, month));
`;

export const DEFAULT_SHIFTS: [string, string, string, number][] = [
  ["Дневна", "08:00", "17:00", 8],
  ["Втора смяна", "14:00", "22:00", 8],
  ["Нощна", "22:00", "06:00", 8],
  ["12 ч. дневна", "07:00", "19:00", 11],
  ["12 ч. нощна", "19:00", "07:00", 11],
];

const ready = new WeakSet<object>();
export async function ensureTimesheet(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(TS_DDL);
  if (!(await pg.query("select 1 from shifts limit 1")).rows.length)
    for (const s of DEFAULT_SHIFTS) await pg.query("insert into shifts (name, start_at, end_at, hours) values ($1,$2,$3,$4)", s);
  await pg.query("insert into ts_settings (id) values (1) on conflict do nothing");
  ready.add(pg);
}

/** Нощни часове (22:00–06:00) в смяна от start до end, вкл. през полунощ. */
export function nightHours(start: string, end: string) {
  const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
  const a = toMin(start);
  let b = toMin(end);
  if (b <= a) b += 1440;
  let n = 0;
  for (let t = a; t < b; t += 15) { const x = t % 1440; if (x >= 1320 || x < 360) n += 15; }
  return n / 60;
}

export type TsSettings = { night_rate: number; ot_weekday: number; ot_weekend: number; ot_holiday: number };
export type TsEmp = EmpIn & { hours: number; work_mode: "normal" | "summed"; summed_months: number; email: string | null; iban: string | null };
export type DayRec = { hours: number; night: number };

const iso = (d: Date) => d.toISOString().slice(0, 10);
export function monthDays(y: number, m: number) {
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => iso(new Date(Date.UTC(y, m - 1, i + 1))));
}
export const dayKind = (date: string): "work" | "weekend" | "holiday" => {
  const d = new Date(date + "T00:00:00Z");
  if (holidays(d.getUTCFullYear()).has(date)) return "holiday";
  return isWorkday(d) ? "work" : "weekend";
};

/** Първи месец от периода на сумирано изчисляване (периодите започват от януари). */
export const periodStart = (m: number, n: number) => Math.floor((m - 1) / n) * n + 1;

export type OtResult = {
  worked: number; norm: number; ot50: number; ot75: number; ot100: number; night: number;
  rate: number; amountOt: number; amountNight: number; periodInfo?: { from: number; to: number; worked: number; norm: number; closes: boolean };
};

/** Норма часове за служителя за месеца: работни дни без дните в отпуск/болничен, по часовете на ден. */
export function normHours(e: TsEmp, leaves: LeaveIn[], y: number, m: number) {
  const off = new Set<string>();
  for (const l of leaves.filter((l) => l.employee_id === e.id))
    for (const d of monthDays(y, m)) if (d >= l.date_from && d <= l.date_to) off.add(d);
  return monthDays(y, m).filter((d) => dayKind(d) === "work" && !off.has(d) && d >= e.start_date && (!e.end_date || d <= e.end_date)).length * e.hours;
}

/** Часова ставка в центове: (заплата + класа) / (работни дни × часове на ден). */
export function hourlyRate(e: TsEmp, y: number, m: number) {
  const wd = monthDays(y, m).filter((d) => dayKind(d) === "work").length;
  const classAmt = Math.round((e.gross * (e.class_pct ?? 0.6) * seniorityYears(e, y, m)) / 100);
  return (e.gross + classAmt) / (wd * e.hours);
}

/**
 * Изчислява извънреден и нощен труд.
 * Нормално работно време: над нормата в работен ден +50%, в почивен ден +75%, в празник +100% (часовете се плащат изцяло).
 * Сумирано: празниците получават само добавката (+100%), а извънредните часове се смятат в края на периода спрямо нормата за целия период.
 */
export function overtime(e: TsEmp, leaves: LeaveIn[], days: Map<string, DayRec>, y: number, m: number, s: TsSettings, periodDays?: Map<string, DayRec>): OtResult {
  const rate = hourlyRate(e, y, m);
  let worked = 0, night = 0, ot50 = 0, ot75 = 0, ot100 = 0;
  for (const d of monthDays(y, m)) {
    const r = days.get(d);
    if (!r) continue;
    worked += r.hours; night += r.night;
    const k = dayKind(d);
    if (k === "holiday") ot100 += r.hours;
    else if (e.work_mode === "normal") {
      if (k === "weekend") ot75 += r.hours;
      else ot50 += Math.max(0, r.hours - e.hours);
    }
  }
  const norm = normHours(e, leaves, y, m);
  let periodInfo: OtResult["periodInfo"];
  if (e.work_mode === "summed") {
    const n = Math.max(1, Math.min(12, e.summed_months || 3));
    const from = periodStart(m, n), to = Math.min(12, from + n - 1);
    let pw = 0, pn = 0;
    for (let mm = from; mm <= m; mm++) {
      pn += normHours(e, leaves, y, mm);
      for (const d of monthDays(y, mm)) { const r = periodDays?.get(d) ?? (mm === m ? days.get(d) : undefined); if (r && dayKind(d) !== "holiday") pw += r.hours; }
    }
    const closes = m === to;
    if (closes) ot50 = Math.max(0, pw - pn);
    periodInfo = { from, to, worked: pw, norm: pn, closes };
  }
  // в сумирания режим празничните часове са в графика: плаща се само добавката
  const holidayMult = e.work_mode === "summed" ? s.ot_holiday / 100 : 1 + s.ot_holiday / 100;
  const amountOt = Math.round(rate * (ot50 * (1 + s.ot_weekday / 100) + ot75 * (1 + s.ot_weekend / 100) + ot100 * holidayMult));
  const amountNight = Math.round(night * s.night_rate);
  return { worked, norm, ot50, ot75, ot100, night, rate, amountOt, amountNight, periodInfo };
}

export const TS_NOTE = "Табел:";

export async function tsEmployees(pg: Q, y: number, m: number): Promise<TsEmp[]> {
  await ensureTimesheet(pg);
  const first = `${y}-${String(m).padStart(2, "0")}-01`, last = monthDays(y, m).at(-1)!;
  return (await pg.query<TsEmp>(
    `select id, name, gross, start_date::text, end_date::text, prior_months, class_pct::float class_pct, hours, work_mode, summed_months, email, iban
     from employees where start_date <= $2 and (end_date is null or end_date >= $1) order by name`, [first, last])).rows;
}

export async function tsData(pg: Q, y: number, m: number) {
  await ensureTimesheet(pg);
  const emps = await tsEmployees(pg, y, m);
  const leaves = (await pg.query<LeaveIn>("select employee_id, kind, date_from::text, date_to::text, sick_reason from leaves")).rows;
  const s = (await pg.query<TsSettings>("select night_rate, ot_weekday, ot_weekend, ot_holiday from ts_settings where id=1")).rows[0];
  const yearFrom = `${y}-01-01`, last = monthDays(y, m).at(-1)!;
  const rows = (await pg.query<{ employee_id: number; date: string; hours: number; night: number }>(
    "select employee_id, date::text, hours::float hours, night::float night from timesheet where date between $1 and $2", [yearFrom, last])).rows;
  const byEmp = new Map<number, Map<string, DayRec>>();
  for (const r of rows) {
    if (!byEmp.has(r.employee_id)) byEmp.set(r.employee_id, new Map());
    byEmp.get(r.employee_id)!.set(r.date, { hours: r.hours, night: r.night });
  }
  const prefix = `${y}-${String(m).padStart(2, "0")}`;
  const shifts = (await pg.query<{ id: number; name: string; start_at: string; end_at: string; hours: number }>("select id, name, start_at, end_at, hours::float hours from shifts order by id")).rows;
  const run = (await pg.query<{ approved_at: string | null }>("select approved_at::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
  return {
    settings: s, shifts, leaves, approved: !!run?.approved_at,
    rows: emps.map((e) => {
      const all = byEmp.get(e.id) ?? new Map<string, DayRec>();
      const month = new Map([...all].filter(([d]) => d.startsWith(prefix)));
      return { e, days: month, ot: overtime(e, leaves, month, y, m, s, all) };
    }),
  };
}

/** Записва извънредния и нощния труд от табела като бонуси в заплатите за месеца (замества предишно прехвърляне). */
export async function transferToPayroll(t: Transaction, y: number, m: number) {
  const { rows } = await tsData(t, y, m);
  await t.query("delete from pay_items where year=$1 and month=$2 and kind='bonus' and note like $3 and payment_id is null", [y, m, TS_NOTE + "%"]);
  let n = 0;
  for (const { e, ot } of rows) {
    const h = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");
    if (ot.amountOt > 0) {
      const parts = [ot.ot50 && `${h(ot.ot50)} ч. +50%`, ot.ot75 && `${h(ot.ot75)} ч. почивни дни`, ot.ot100 && `${h(ot.ot100)} ч. празници`].filter(Boolean).join(", ");
      await t.query("insert into pay_items (employee_id, year, month, kind, amount, note) values ($1,$2,$3,'bonus',$4,$5)", [e.id, y, m, ot.amountOt, `${TS_NOTE} извънреден труд (${parts})`]);
      n++;
    }
    if (ot.amountNight > 0) {
      await t.query("insert into pay_items (employee_id, year, month, kind, amount, note) values ($1,$2,$3,'bonus',$4,$5)", [e.id, y, m, ot.amountNight, `${TS_NOTE} нощен труд ${h(ot.night)} ч.`]);
      n++;
    }
  }
  return n;
}
