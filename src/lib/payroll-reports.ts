import "server-only";
import { db } from "./db";
import { payrollMonth, NOW } from "./queries";
import type { MonthLine } from "./payroll";
import { workdaysBetween } from "./payroll";

/** Одобрените месеци от годината (до текущия) с изчисленията по служители. */
export async function yearLines(y: number) {
  const out: { month: number; approved: boolean; lines: MonthLine[] }[] = [];
  const lastM = y < NOW.year ? 12 : y === NOW.year ? NOW.month : 0;
  for (let m = 1; m <= lastM; m++) {
    const r = await payrollMonth(y, m);
    out.push({ month: m, approved: r.approved, lines: r.lines });
  }
  return out;
}

export async function sickJournal(y: number) {
  const pg = await db();
  const rows = (await pg.query<{ id: number; name: string; date_from: string; date_to: string; sheet_no: string | null; sick_reason: string | null }>(
    `select l.id, e.name, l.date_from::text, l.date_to::text, l.sheet_no, l.sick_reason from leaves l join employees e on e.id=l.employee_id
     where l.kind='sick' and extract(year from l.date_from)=$1 order by l.date_from desc`, [y])).rows;
  return rows.map((r) => { const d = workdaysBetween(r.date_from, r.date_to); return { ...r, days: d, employer: Math.min(3, d), noi: Math.max(0, d - 3) }; });
}

/** Трудов стаж: години, месеци, дни между две дати (включително). */
export function serviceLength(from: string, to: string) {
  const a = new Date(from + "T00:00:00Z"), b = new Date(new Date(to + "T00:00:00Z").getTime() + 864e5);
  let y = b.getUTCFullYear() - a.getUTCFullYear(), m = b.getUTCMonth() - a.getUTCMonth(), d = b.getUTCDate() - a.getUTCDate();
  if (d < 0) { m--; d += 30; }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
