import "server-only";
// Данни за Приложение № 9 към НПОПДОО (болничен, подава се в НОИ до 10-о число на следващия месец).
// CSV и XML тук са помощни. Черновата е отхвърлена от официалната схема и услугата на НОИ.
import { db } from "./db";
import { employerPaysSick, firstWorkdays, sickEmployerDays, sickEpisodeStarts, workdaysBetween } from "./payroll";
import { ddmmyyyy } from "./nap-common";

export type Pril9Row = {
  leaveId: number; employeeId: number; name: string; egn: string; sheetNo: string; sheetIssuedOn: string | null; from: string; to: string; reason: string;
  workdays: number; employerDays: number; noiDays: number; hours: number; iban: string; seniorityMonths: number; noiSent: string | null;
};

export async function pril9Rows(id?: number): Promise<{ company: { eik: string; name: string; address: string; manager: string; phone: string; email: string }; rows: Pril9Row[] }> {
  const pg = await db();
  const company = (await pg.query<{ eik: string; name: string; address: string; manager: string; phone: string; email: string }>("select eik, name, address, manager, phone, email from settings where id=1")).rows[0];
  const r = (await pg.query<{ id: number; employee_id: number; name: string; egn: string; sheet_no: string | null; sheet_issued_on: string | null; date_from: string; date_to: string; sick_reason: string | null; hours: number; iban: string | null; start_date: string; prior_months: number; noi_sent: string | null }>(
    `select l.id, l.employee_id, e.name, e.egn, l.sheet_no, l.sheet_issued_on::text, l.date_from::text, l.date_to::text, l.sick_reason, e.hours, e.iban, e.start_date::text, e.prior_months, l.noi_sent::text
     from leaves l join employees e on e.id=l.employee_id where l.kind='sick' order by l.date_from`)).rows;
  const leaves = r.map((l) => ({ ...l, kind: "sick" as const }));
  const starts = sickEpisodeStarts(leaves);
  const months = (a: string, b: string) => { const [y1, m1] = a.split("-").map(Number), [y2, m2] = b.split("-").map(Number); return Math.max(0, (y2 * 12 + m2) - (y1 * 12 + m1)); };
  return {
    company,
    rows: leaves.filter((l) => id ? l.id === id : !l.noi_sent).map((l) => {
      const start = starts.get(l)!;
      const wd = workdaysBetween(l.date_from, l.date_to), emp = employerPaysSick(l.sick_reason) ? firstWorkdays(start, sickEmployerDays(start)).filter((d) => d >= l.date_from && d <= l.date_to).length : 0;
      return {
        leaveId: l.id, employeeId: l.employee_id, name: l.name, egn: l.egn, sheetNo: l.sheet_no ?? "", sheetIssuedOn: l.sheet_issued_on, from: l.date_from, to: l.date_to, reason: l.sick_reason ?? "общо заболяване",
        workdays: wd, employerDays: emp, noiDays: wd - emp, hours: l.hours, iban: l.iban ?? "", seniorityMonths: (l.prior_months ?? 0) + months(l.start_date, l.date_from), noiSent: l.noi_sent,
      };
    }),
  };
}

export function pril9Csv(d: Awaited<ReturnType<typeof pril9Rows>>) {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const head = ["ЕИК на осигурителя", "Осигурител", "ЕГН", "Имена", "Болничен лист №", "Дата на издаване", "От", "До", "Причина", "Работни дни", "Дни за сметка на работодателя", "Дни за сметка на НОИ", "Работно време (ч.)", "IBAN за обезщетението", "Ориентировъчен стаж (месеци)"];
  return "﻿" + [head, ...d.rows.map((r) => [d.company.eik, d.company.name, r.egn, r.name, r.sheetNo, r.sheetIssuedOn ? ddmmyyyy(r.sheetIssuedOn, ".") : "", ddmmyyyy(r.from, "."), ddmmyyyy(r.to, "."), r.reason, r.workdays, r.employerDays, r.noiDays, r.hours, r.iban, r.seniorityMonths])]
    .map((r) => r.map(q).join(";")).join("\r\n");
}

const x = (s: string | number) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export function pril9XmlDraft(d: Awaited<ReturnType<typeof pril9Rows>>) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ЧЕРНОВА. Структурата НЕ е по официалната схема на НОИ (Schemas_082022.zip). Не я подавайте без проверка
     в https://ebenefits.nssi.bg/ISEODD_FileCheck082022 и без преобразуване към официалния формат. -->
<Prilojenie9 version="draft">
  <Osiguritel eik="${x(d.company.eik)}" name="${x(d.company.name)}" address="${x(d.company.address)}" manager="${x(d.company.manager)}" phone="${x(d.company.phone)}" />
${d.rows.map((r) => `  <Bolnichen sheet="${x(r.sheetNo)}" egn="${x(r.egn)}" name="${x(r.name)}" from="${r.from}" to="${r.to}" reason="${x(r.reason)}"
    workdays="${r.workdays}" employerDays="${r.employerDays}" noiDays="${r.noiDays}" hours="${r.hours}" iban="${x(r.iban)}" seniorityMonths="${r.seniorityMonths}" />`).join("\n")}
</Prilojenie9>
`;
}
