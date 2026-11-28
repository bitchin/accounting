"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "./db";
import { dayKind, ensureTimesheet, monthDays, nightHours, transferToPayroll } from "./timesheet";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const num = (v: FormDataEntryValue | null) => { const n = Number(str(v).replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

async function guard(y: number, m: number) {
  const pg = await db();
  await ensureTimesheet(pg);
  const run = (await pg.query<{ approved_at: string | null }>("select approved_at::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
  if (run?.approved_at) back(`/payroll/timesheet?p=${ym(y, m)}`, "Заплатите за месеца са одобрени. За да промените табела, първо отменете одобрението.");
  return pg;
}

/** Записва часовете на един служител за целия месец от решетката. */
export async function saveTimesheet(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month")), id = Number(fd.get("employee_id"));
  const pg = await guard(y, m);
  for (const d of monthDays(y, m)) {
    const h = num(fd.get(`h_${d}`)), n = num(fd.get(`n_${d}`));
    if (h < 0 || h > 24 || n < 0 || n > h) back(`/payroll/timesheet?p=${ym(y, m)}`, `Невалидни часове за ${Number(d.slice(8))}-о число: нощните не може да са повече от общите, а общите от 24.`);
  }
  await pg.transaction(async (t) => {
    await t.query("delete from timesheet where employee_id=$1 and date between $2 and $3", [id, `${ym(y, m)}-01`, monthDays(y, m).at(-1)]);
    for (const d of monthDays(y, m)) {
      const h = num(fd.get(`h_${d}`)), n = num(fd.get(`n_${d}`));
      if (h > 0) await t.query("insert into timesheet (employee_id, date, hours, night) values ($1,$2,$3,$4)", [id, d, h, n]);
    }
  });
  done(`/payroll/timesheet?p=${ym(y, m)}&saved=1#e${id}`);
}

/** Попълва смяна за период: за всички или за един служител; само работни дни, всеки ден или по схема „2 на 2“. */
export async function applyShift(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await guard(y, m);
  const emp = str(fd.get("employee_id")), shiftId = Number(fd.get("shift_id")), pattern = str(fd.get("pattern")) || "work";
  const from = str(fd.get("from")) || `${ym(y, m)}-01`, to = str(fd.get("to")) || monthDays(y, m).at(-1)!;
  const sh = (await pg.query<{ start_at: string; end_at: string; hours: number }>("select start_at, end_at, hours::float hours from shifts where id=$1", [shiftId])).rows[0];
  if (!sh) back(`/payroll/timesheet?p=${ym(y, m)}`, "Изберете смяна.");
  const night = Math.min(sh.hours, nightHours(sh.start_at, sh.end_at));
  const ids = emp && emp !== "all" ? [Number(emp)] : (await pg.query<{ id: number }>("select id from employees where end_date is null or end_date >= $1", [from])).rows.map((r) => r.id);
  const leaves = (await pg.query<{ employee_id: number; date_from: string; date_to: string }>("select employee_id, date_from::text, date_to::text from leaves")).rows;
  await pg.transaction(async (t) => {
    for (const id of ids) {
      const e = (await t.query<{ start_date: string; end_date: string | null }>("select start_date::text, end_date::text from employees where id=$1", [id])).rows[0];
      let i = 0;
      for (const d of monthDays(y, m).filter((d) => d >= from && d <= to)) {
        const idx = i++;
        if (d < e.start_date || (e.end_date && d > e.end_date)) continue;
        if (leaves.some((l) => l.employee_id === id && d >= l.date_from && d <= l.date_to)) continue;
        const on = pattern === "all" ? true : pattern === "2x2" ? idx % 4 < 2 : dayKind(d) === "work";
        if (!on) { if (pattern === "2x2") await t.query("delete from timesheet where employee_id=$1 and date=$2", [id, d]); continue; }
        await t.query("insert into timesheet (employee_id, date, hours, night) values ($1,$2,$3,$4) on conflict (employee_id, date) do update set hours=excluded.hours, night=excluded.night", [id, d, sh.hours, night]);
      }
    }
  });
  done(`/payroll/timesheet?p=${ym(y, m)}&saved=1`);
}

export async function clearTimesheet(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await guard(y, m);
  await pg.query("delete from timesheet where date between $1 and $2", [`${ym(y, m)}-01`, monthDays(y, m).at(-1)]);
  done(`/payroll/timesheet?p=${ym(y, m)}`);
}

export async function saveWorkMode(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month")), id = Number(fd.get("employee_id"));
  const pg = await guard(y, m);
  const mode = str(fd.get("work_mode")) === "summed" ? "summed" : "normal";
  const months = Math.max(1, Math.min(12, Number(fd.get("summed_months")) || 3));
  await pg.query("update employees set work_mode=$2, summed_months=$3 where id=$1", [id, mode, months]);
  done(`/payroll/timesheet?p=${ym(y, m)}&saved=1#e${id}`);
}

export async function saveShift(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await db();
  await ensureTimesheet(pg);
  const name = str(fd.get("name")), a = str(fd.get("start_at")), b = str(fd.get("end_at")), h = num(fd.get("hours"));
  if (!name || !/^\d\d:\d\d$/.test(a) || !/^\d\d:\d\d$/.test(b) || h <= 0 || h > 24) back(`/payroll/timesheet?p=${ym(y, m)}`, "Попълнете име, начало, край и часове на смяната.");
  await pg.query("insert into shifts (name, start_at, end_at, hours) values ($1,$2,$3,$4)", [name, a, b, h]);
  done(`/payroll/timesheet?p=${ym(y, m)}&saved=1`);
}

export async function deleteShift(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await db();
  await pg.query("delete from shifts where id=$1", [Number(fd.get("id"))]);
  done(`/payroll/timesheet?p=${ym(y, m)}`);
}

export async function saveTsSettings(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await db();
  await ensureTimesheet(pg);
  const nr = Math.round(num(fd.get("night_rate")) * 100);
  const w = Math.round(num(fd.get("ot_weekday"))), we = Math.round(num(fd.get("ot_weekend"))), h = Math.round(num(fd.get("ot_holiday")));
  if (nr < 0 || w < 50 || we < 75 || h < 100) back(`/payroll/timesheet?p=${ym(y, m)}`, "Минимумите по Кодекса на труда са +50%, +75% и +100%.");
  await pg.query("update ts_settings set night_rate=$1, ot_weekday=$2, ot_weekend=$3, ot_holiday=$4 where id=1", [nr, w, we, h]);
  done(`/payroll/timesheet?p=${ym(y, m)}&saved=1`);
}

export async function transferAction(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const pg = await guard(y, m);
  const n = await pg.transaction((t) => transferToPayroll(t, y, m));
  done(`/payroll?p=${ym(y, m)}&ts=${n}`);
}
