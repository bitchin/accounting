import "server-only";
// Тримесечен отчет за наетите лица, отработеното време, средствата за работна заплата и други разходи за труд (НСИ).
// Опростено: средносписъчният брой е средно на ден за календарните дни (без изключване на отпуск по майчинство).
import { db } from "./db";
import { payrollMonth } from "./queries";
import { monthDays, tsData } from "./timesheet";
import { empExtra } from "./payroll-ext";

export async function nsiQuarter(y: number, q: number) {
  const pg = await db();
  const ex = await empExtra(pg);
  const emps = (await pg.query<{ id: number; start_date: string; end_date: string | null; hours: number }>("select id, start_date::text, end_date::text, hours from employees")).rows;
  const months = [3 * q - 2, 3 * q - 1, 3 * q];
  type Row = { m: number; approved: boolean; avg: number; atEnd: number; hours: number; overtime: number; leaveHours: number; basic: number; leavePay: number; extra: number; sick: number; er: number; gross: number; mgmtCount: number; mgmtPay: number; civilCount: number; civilPay: number };
  const out: Row[] = [];
  for (const m of months) {
    const days = monthDays(y, m);
    const kind = (id: number) => ex.get(id)?.contract_type ?? "labour";
    const labour = emps.filter((e) => kind(e.id) === "labour");
    const daily = days.reduce((t, d) => t + labour.filter((e) => e.start_date <= d && (!e.end_date || e.end_date >= d)).length, 0);
    const lastDay = days.at(-1)!;
    const atEnd = labour.filter((e) => e.start_date <= lastDay && (!e.end_date || e.end_date >= lastDay)).length;
    const { lines, approved } = await payrollMonth(y, m);
    const ts = await tsData(pg, y, m);
    const L = lines.filter((l) => l.contractType === "labour");
    let hours = 0, overtime = 0, leaveHours = 0, basic = 0, leavePay = 0, extra = 0, sick = 0, er = 0, gross = 0;
    for (const l of L) {
      const e = emps.find((x) => x.id === l.id)!;
      const row = ts.rows.find((r) => r.e.id === l.id);
      const tsHours = row && row.days.size ? row.ot.worked : null;
      hours += tsHours ?? l.worked * e.hours;
      overtime += row ? row.ot.ot50 + row.ot.ot75 + row.ot.ot100 : 0;
      leaveHours += l.paidLeave * e.hours;
      const dailyRate = (l.contract + l.classAmt) / l.workdays;
      const lp = Math.round(dailyRate * l.paidLeave);
      const salaryPart = l.gross - l.bonus; // заплата + класа за платените дни
      leavePay += lp;
      const classWorked = Math.round((l.classAmt / l.workdays) * l.worked);
      basic += salaryPart - lp - classWorked; // сумата на трите части е равна на брутото
      extra += classWorked + l.bonus;
      sick += l.sickEmployer; er += l.erTotal; gross += l.gross;
    }
    const mg = lines.filter((l) => l.contractType === "management");
    const civ = (await pg.query<{ n: number; s: number }>("select count(*)::int n, coalesce(sum(amount),0)::int s from civil_contracts where extract(year from date)=$1 and extract(month from date)=$2", [y, m])).rows[0];
    out.push({ m, approved, avg: daily / days.length, atEnd, hours, overtime, leaveHours, basic, leavePay, extra, sick, er, gross,
      mgmtCount: mg.length, mgmtPay: mg.reduce((t, l) => t + l.gross, 0), civilCount: civ.n, civilPay: civ.s });
  }
  const sum = (k: keyof Row) => out.reduce((t, r) => t + Number(r[k]), 0);
  return { months: out, total: { avg: sum("avg") / 3, atEnd: out.at(-1)!.atEnd, hours: sum("hours"), overtime: sum("overtime"), leaveHours: sum("leaveHours"), basic: sum("basic"), leavePay: sum("leavePay"), extra: sum("extra"), sick: sum("sick"), er: sum("er"), gross: sum("gross"), mgmtCount: out.at(-1)!.mgmtCount, mgmtPay: sum("mgmtPay"), civilCount: sum("civilCount"), civilPay: sum("civilPay") } };
}
