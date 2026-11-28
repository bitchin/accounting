"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "./db";
import { getCompany, payrollMonth } from "./queries";
import { ensureTimesheet } from "./timesheet";
import { mailConfigured, sendMail } from "./mail";
import { slipHtml, slipText } from "./payslip";
import { monthName } from "./format";
import { logError } from "./errlog";

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** Изпраща фишовете по имейл на всички служители с имейл (или само на един). */
export async function sendPayslips(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month")), only = Number(fd.get("employee_id")) || 0;
  const url = `/payroll/payslips?p=${ym(y, m)}`;
  if (!mailConfigured()) redirect(`${url}&err=${encodeURIComponent("Изпращането не е настроено. Използвайте бутоните „Отвори в пощата“ или вижте указанията долу.")}`);
  const pg = await db();
  await ensureTimesheet(pg);
  const [{ lines }, company] = await Promise.all([payrollMonth(y, m), getCompany()]);
  const emps = new Map((await pg.query<{ id: number; email: string | null; role: string }>("select id, email, role from employees")).rows.map((r) => [r.id, r]));
  const period = `${monthName(m - 1)} ${y}`;
  let sent = 0, failed = 0;
  for (const l of lines) {
    const e = emps.get(l.id);
    if (!e?.email || (only && l.id !== only)) continue;
    try {
      await sendMail({ to: e.email, subject: `Фиш за заплата – ${period}`, text: slipText(company.name, l.name, period, l), html: slipHtml(company.name, company.eik, l.name, e.role, period, l) });
      await pg.query("insert into payslip_sent (employee_id, year, month) values ($1,$2,$3) on conflict (employee_id, year, month) do update set sent_at=now()", [l.id, y, m]);
      sent++;
    } catch (err) { failed++; logError("payslip-mail", err); }
  }
  revalidatePath("/", "layout");
  redirect(failed ? `${url}&err=${encodeURIComponent(`Изпратени ${sent}, неуспешни ${failed}. Проверете настройките за поща.`)}` : `${url}&sent=${sent}`);
}
