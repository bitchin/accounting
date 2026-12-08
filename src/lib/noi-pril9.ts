import "server-only";
// Данни за Приложение № 9 към НПОПДОО (болничен, подава се в НОИ до 10-о число на следващия месец).
// CSV и XML тук са помощни. Черновата е отхвърлена от официалната схема и услугата на НОИ.
import { db } from "./db";
import { employerPaysSick, firstWorkdays, sickEmployerDays, sickEpisodeStarts, workdaysBetween } from "./payroll";
import { ddmmyyyy } from "./nap-common";
import { egnValid } from "./nap-check";
import { checkEik } from "./validate";
import { ensureNapCodes, napCodes } from "./nap-codes";
import { NOI_TP, pril9Xml, type Pril9Doc, type Pril9Month } from "./noi-pril9-xml";

export type Pril9Row = {
  leaveId: number; employeeId: number; name: string; egn: string; sheetNo: string; sheetIssuedOn: string | null; inboundNo: string; inboundOn: string | null; from: string; to: string; reason: string;
  workdays: number; employerDays: number; noiDays: number; hours: number; iban: string; seniorityMonths: number; noiSent: string | null;
};

export async function pril9Rows(id?: number): Promise<{ company: { eik: string; name: string; address: string; manager: string; phone: string; email: string }; rows: Pril9Row[] }> {
  const pg = await db();
  const company = (await pg.query<{ eik: string; name: string; address: string; manager: string; phone: string; email: string }>("select eik, name, address, manager, phone, email from settings where id=1")).rows[0];
  const r = (await pg.query<{ id: number; employee_id: number; name: string; egn: string; sheet_no: string | null; sheet_issued_on: string | null; inbound_no: string | null; inbound_on: string | null; date_from: string; date_to: string; sick_reason: string | null; hours: number; iban: string | null; start_date: string; prior_months: number; noi_sent: string | null }>(
    `select l.id, l.employee_id, e.name, e.egn, l.sheet_no, l.sheet_issued_on::text, l.inbound_no, l.inbound_on::text, l.date_from::text, l.date_to::text, l.sick_reason, e.hours, e.iban, e.start_date::text, e.prior_months, l.noi_sent::text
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
        leaveId: l.id, employeeId: l.employee_id, name: l.name, egn: l.egn, sheetNo: l.sheet_no ?? "", sheetIssuedOn: l.sheet_issued_on, inboundNo: l.inbound_no ?? String(l.id), inboundOn: l.inbound_on ?? l.sheet_issued_on ?? l.date_from, from: l.date_from, to: l.date_to, reason: l.sick_reason ?? "общо заболяване",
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

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function monthsOf(from: string, to: string): Pril9Month[] {
  const out: Pril9Month[] = [];
  let [y, m] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  while (y * 12 + m <= y2 * 12 + m2) {
    const first = `${y}-${String(m).padStart(2, "0")}-01`, last = `${y}-${String(m).padStart(2, "0")}-${String(lastDay(y, m)).padStart(2, "0")}`;
    const a = from > first ? from : first, b = to < last ? to : last;
    out.push({ year: y, month: m, fromDay: Number(a.slice(8, 10)), toDay: Number(b.slice(8, 10)), days: workdaysBetween(a, b) });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Липсващи данни за валиден файл (показват се на страницата преди изтегляне). */
export function pril9Problems(d: Awaited<ReturnType<typeof pril9Rows>>, tp: number): string[] {
  const p: string[] = [];
  if (!NOI_TP[tp]) p.push("Не е избрано териториално поделение на НОИ ([Данни за фирмата → Кодове за декларациите към НАП](/settings#nap)).");
  { const e = checkEik(d.company.eik); if (e || !d.company.eik) p.push(`ЕИК на фирмата: ${e ?? "липсва"}`); }
  if (!d.company.manager) p.push("Липсва управител/длъжностно лице (Настройки).");
  for (const r of d.rows) {
    if (r.sheetNo.length !== 12) p.push(`${r.name}: номерът на болничния лист трябва да е точно 12 знака (сега „${r.sheetNo}“).`);
    if (!egnValid(r.egn)) p.push(`${r.name}: ЕГН ${r.egn} е невалидно (10 цифри с вярна контролна цифра). НОИ го отхвърля.`);
  }
  return p;
}

export async function pril9XmlFile(d: Awaited<ReturnType<typeof pril9Rows>>): Promise<string> {
  const pg = await db();
  await ensureNapCodes(pg);
  const nc = await napCodes(pg);
  const tp = Number((await pg.query<{ noi_ro: number | null }>("select noi_ro from settings where id=1")).rows[0]?.noi_ro) || 0;
  const city = nc.city || "—";
  const region = (NOI_TP[tp] ?? city).replace(/^София-.*/, "София");
  const docs: Pril9Doc[] = d.rows.map((r) => ({
    sheetNo: r.sheetNo, issuedOn: r.sheetIssuedOn, inboundNo: r.inboundNo, inboundOn: r.inboundOn, from: r.from, to: r.to, egn: r.egn, idType: /^\d{10}$/.test(r.egn) ? 0 : 2, name: r.name,
    months: monthsOf(r.from, r.to), dayHours: r.hours, seniorityMonths: r.seniorityMonths, iban: r.iban,
  }));
  return pril9Xml({
    eik: d.company.eik, companyName: d.company.name, tp, region, subRegion: city, city, postcode: nc.postcode, address: d.company.address || city,
    phone: d.company.phone ?? "", email: d.company.email ?? "", repName: d.company.manager, repPosition: "Управител", source: d.company.eik, now: new Date(), docs,
  });
}
