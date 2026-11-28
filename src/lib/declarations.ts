import "server-only";
import { db } from "./db";
import { payrollMonth } from "./queries";
import { calcCivil } from "./civil";

/** Данни за Декларация обр. 1 (по служител) и обр. 6 (общо за плащане) за месец. */
export async function declarations(y: number, m: number) {
  const pg = await db();
  const { lines, approved } = await payrollMonth(y, m);
  const egn = new Map((await pg.query<{ id: number; egn: string }>("select id, egn from employees")).rows.map((r) => [r.id, r.egn]));
  const d1 = lines.map((l) => ({
    id: l.id, egn: egn.get(l.id) ?? "", name: l.name, type: l.contractType === "management" ? "10" : "01", workdays: l.worked + l.paidLeave + (l.otherPaid ?? 0), leave: l.paidLeave, sick: l.sick, unpaid: l.unpaid,
    gross: l.gross, base: l.base, healthLeaveBase: l.year === 2026 && l.contractType === "labour" ? l.healthLeaveBase ?? null : null,
    doo: l.empDoo + l.erDoo, tzpb: l.erTzpb, dzpo: l.empDzpo + l.erDzpo, zo: l.empZo + l.erZo, tax: l.tax,
  }));
  const s = (k: keyof (typeof d1)[number]) => d1.reduce((t, r) => t + (r[k] as number), 0);
  // граждански договори, приети през месеца
  const civ = (await pg.query<{ name: string; egn: string; amount: number; insured: boolean }>(
    "select name, egn, amount, insured from civil_contracts where extract(year from date)=$1 and extract(month from date)=$2", [y, m])).rows.map((c) => ({ ...c, x: calcCivil(c.amount, c.insured) }));
  const cs = (f: (x: ReturnType<typeof calcCivil>) => number) => civ.reduce((t, c) => t + f(c.x), 0);
  const d6 = [
    { code: "Държавно обществено осигуряване (ДОО)", amount: s("doo") + s("tzpb") + cs((x) => x.empPension + x.erPension) },
    { code: "Допълнително задължително пенсионно осигуряване (ДЗПО)", amount: s("dzpo") + cs((x) => x.empDzpo + x.erDzpo) },
    { code: "Здравно осигуряване (ЗО)", amount: s("zo") + cs((x) => x.empZo + x.erZo) },
    { code: "Данък по чл. 42 ЗДДФЛ (заплати)", amount: s("tax") },
    ...(civ.length ? [{ code: "Данък по чл. 65 ЗДДФЛ (граждански договори)", amount: cs((x) => x.tax) }] : []),
  ];
  return { approved, d1, d6, civil: civ.map((c) => ({ name: c.name, egn: c.egn, amount: c.amount, base: c.x.base, tax: c.x.tax })), total: d6.reduce((t, r) => t + r.amount, 0), due: new Date(Date.UTC(y, m, 25)).toISOString().slice(0, 10) };
}
