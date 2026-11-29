"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, createPayment, db, payPayroll } from "./db";
import { SETTLEMENT } from "./final-settlement";
import { ensurePayrollExt } from "./payroll-ext";
import { safeLocalPath } from "./security-policy";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

export async function payPayrollAction(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month")), date = str(fd.get("date"));
  const run = (await pg.query<{ approved_at: string | null; paid_on: string | null }>("select approved_at::text, paid_on::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
  if (!run?.approved_at) back(`/payroll?p=${ym(y, m)}`, "Първо одобрете заплатите.");
  if (run.paid_on) back(`/payroll?p=${ym(y, m)}`, "Заплатите вече са изплатени.");
  await pg.transaction((t) => payPayroll(t, y, m, date));
  done(`/payroll?p=${ym(y, m)}&paid=1`);
}

export async function terminateEmployee(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), date = str(fd.get("end_date")), reason = str(fd.get("end_reason"));
  const e = (await pg.query<{ start_date: string }>("select start_date::text from employees where id=$1", [id])).rows[0];
  if (!e) redirect("/employees");
  if (!date || date < e.start_date) back(`/employees/${id}`, "Датата на прекратяване е преди началото на работа.");
  await pg.query("update employees set end_date=$2, end_reason=$3, end_notified_at=null where id=$1", [id, date, reason]);
  done(`/employees/${id}?ended=1`);
}

export async function cancelTermination(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  await pg.query("update employees set end_date=null, end_reason=null, end_notified_at=null where id=$1", [id]);
  done(`/employees/${id}`);
}

export async function markNotified(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), kind = str(fd.get("kind")), date = str(fd.get("date"));
  const col = kind === "end" ? "end_notified_at" : "notified_at";
  await pg.query(`update employees set ${col}=$2 where id=$1`, [id, date || null]);
  done(`/employees/${id}`);
}

// ---------- Бонуси, удръжки, аванси ----------
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
async function approved(y: number, m: number) {
  const pg = await db();
  return (await pg.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m])).rows.length > 0;
}

export async function addPayItem(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month")), emp = Number(fd.get("employee_id"));
  const kind = str(fd.get("kind")), amount = cents(fd.get("amount"));
  const url = `/payroll?p=${ym(y, m)}`;
  if (!["bonus", "deduction", "advance"].includes(kind)) back(url, "Невалиден вид.");
  if (!(amount > 0)) back(url, "Сумата трябва да е положителна.");
  if (await approved(y, m)) back(url, "Заплатите за месеца са одобрени. Първо отменете одобрението.");
  await pg.query("insert into pay_items (employee_id, year, month, kind, amount, note) values ($1,$2,$3,$4,$5,$6)", [emp, y, m, kind, amount, str(fd.get("note"))]);
  done(`${url}&open=${emp}`);
}

export async function deletePayItem(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const it = (await pg.query<{ year: number; month: number; employee_id: number; payment_id: number | null }>("select year, month, employee_id, payment_id from pay_items where id=$1", [id])).rows[0];
  if (!it) redirect("/payroll");
  const url = `/payroll?p=${ym(it.year, it.month)}`;
  if (await approved(it.year, it.month)) back(url, "Заплатите за месеца са одобрени. Първо отменете одобрението.");
  if (it.payment_id) back(url, "Авансът вече е изплатен. Първо изтрийте плащането в раздел Банка.");
  await pg.query("delete from pay_items where id=$1", [id]);
  done(`${url}&open=${it.employee_id}`);
}

/** Изплаща аванс по банка: Дт 421 / Кт 503. При изплащане на заплатата се превежда само остатъкът. */
export async function payAdvance(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), date = str(fd.get("date"));
  const it = (await pg.query<{ year: number; month: number; amount: number; payment_id: number | null; name: string; employee_id: number }>(
    "select i.year, i.month, i.amount, i.payment_id, e.name, i.employee_id from pay_items i join employees e on e.id=i.employee_id where i.id=$1 and i.kind='advance'", [id])).rows[0];
  if (!it) redirect("/payroll");
  const url = `/payroll?p=${ym(it.year, it.month)}`;
  if (it.payment_id) back(url, "Авансът вече е изплатен.");
  await pg.transaction(async (t) => {
    const pid = await createPayment(t, { date, direction: "out", amount: it.amount, description: `Аванс за ${String(it.month).padStart(2, "0")}.${it.year}: ${it.name}`, counterAccount: "421" });
    await t.query("update pay_items set payment_id=$2 where id=$1", [id, pid]);
  });
  done(`${url}&open=${it.employee_id}`);
}

/** Данните за болничния (Приложение 9) са подадени в НОИ. */
export async function markNoiSent(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), emp = Number(fd.get("employee_id"));
  await pg.query("update leaves set noi_sent = case when noi_sent is null then $2::date else null end where id=$1 and kind='sick'", [id, str(fd.get("date")) || new Date().toISOString().slice(0, 10)]);
  const ret = str(fd.get("return"));
  done(safeLocalPath(ret, `/employees/${emp}`));
}

export async function saveSickIssueDate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const date = str(fd.get("sheet_issued_on"));
  await pg.query("update leaves set sheet_issued_on=$2::date, inbound_no=$3, inbound_on=$4::date where id=$1 and kind='sick'", [id, date || null, str(fd.get("inbound_no")).slice(0, 15) || null, str(fd.get("inbound_on")) || null]);
  done(`/payroll/noi?id=${id}`);
}

/**
 * Окончателен разчет: добавя избраните обезщетения по КТ като начисления в заплатата за месеца на прекратяване.
 * Повторното записване заменя предишните обезщетения от разчета.
 */
export async function saveSettlement(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensurePayrollExt(pg);
  const id = Number(fd.get("id"));
  const url = `/employees/${id}#settlement`;
  const e = (await pg.query<{ end_date: string | null }>("select end_date::text from employees where id=$1", [id])).rows[0];
  if (!e?.end_date) back(`/employees/${id}`, "Първо прекратете договора.");
  const [y, m] = e.end_date!.split("-").map(Number);
  if ((await pg.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m])).rows.length)
    back(`/employees/${id}`, "Заплатите за месеца на прекратяване са одобрени. Първо отменете одобрението.");
  const NOTE = "Окончателен разчет: ";
  await pg.transaction(async (t) => {
    await t.query("delete from pay_items where employee_id=$1 and year=$2 and month=$3 and note like $4", [id, y, m, `${NOTE}%`]);
    for (const [k, s] of Object.entries(SETTLEMENT)) {
      if (fd.get(`on_${k}`) !== "on") continue;
      const amount = Math.round(parseFloat(str(fd.get(`a_${k}`)).replace(/\s/g, "").replace(",", ".")) * 100);
      if (!(amount > 0)) continue;
      const days = k === "224" ? Number(fd.get("days_224")) || 0 : 0;
      await t.query("insert into pay_items (employee_id, year, month, kind, amount, note, taxable, insurable) values ($1,$2,$3,'bonus',$4,$5,true,$6)",
        [id, y, m, amount, `${NOTE}${s.label}${days ? `, ${days} дни` : ""}`, s.insurable]);
    }
    await audit(t, "update", "settlement", id, { year: y, month: m });
  });
  done(`${url.replace("#settlement", "")}?saved=1#settlement`);
}
