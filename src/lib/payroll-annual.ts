import "server-only";
// Годишно преизчисляване на данъка по чл. 49 ЗДДФЛ (със заплатата за декември или до края на януари).
import { db } from "./db";
import { payrollMonth } from "./queries";
import { RATES } from "./payroll";
import { ensurePayrollExt } from "./payroll-ext";

export const ANNUAL_NOTE = (y: number) => `Годишно преизчисляване ${y}`;

/**
 * За всеки служител с доход през годината: облагаем доход (бруто без необлагаемите части и личните осигуровки),
 * удържан данък (без корекциите от преизчисляване), дължим годишен данък и разлика. reliefs: облекчения, с които се
 * намалява годишната основа (напр. за деца, по декларация от служителя). Включват се одобрените месеци и декември.
 * Преизчисляването се прави само за лицата, които са на трудов договор при работодателя към 31 декември и не подават годишна данъчна декларация (проверява се ръчно).
 */
export async function annualTax(y: number, reliefs: Map<number, number> = new Map()) {
  const pg = await db();
  await ensurePayrollExt(pg);
  const by = new Map<number, { id: number; name: string; months: number; gross: number; ins: number; taxable: number; withheld: number }>();
  // само одобрените месеци плюс декември (преизчисляването обикновено се прави преди одобряването му)
  for (let m = 1; m <= 12; m++) {
    const { lines, approved: ok } = await payrollMonth(y, m);
    if (!ok && m !== 12) continue;
    for (const l of lines) {
      const r = by.get(l.id) ?? { id: l.id, name: l.name, months: 0, gross: 0, ins: 0, taxable: 0, withheld: 0 };
      r.months++; r.gross += l.gross - l.notTaxable; r.ins += l.empTotal;
      r.taxable += l.gross - l.notTaxable - l.empTotal; r.withheld += l.tax - l.taxAdj;
      by.set(l.id, r);
    }
  }
  const posted = new Map((await pg.query<{ employee_id: number; s: number }>(
    "select employee_id, sum(amount)::int s from pay_items where tax_adj and note like $1 group by employee_id", [`${ANNUAL_NOTE(y)}%`])).rows.map((r) => [r.employee_id, r.s]));
  const approved = (await pg.query<{ n: number }>("select count(*)::int n from payroll_runs where year=$1 and approved_at is not null", [y])).rows[0].n;
  const ended = new Map((await pg.query<{ id: number; end_date: string | null }>("select id, end_date::text from employees")).rows.map((r) => [r.id, r.end_date]));
  const rows = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "bg")).map((r) => {
    const relief = Math.min(r.taxable, reliefs.get(r.id) ?? 0);
    const due = Math.round((r.taxable - relief) * RATES.incomeTax);
    const end = ended.get(r.id);
    return { ...r, relief, due, diff: due - r.withheld, posted: posted.get(r.id) ?? 0, eligible: !end || end >= `${y}-12-31` };
  });
  return { rows, approved };
}
