// Платен годишен отпуск по години: полагаем, използван, остатък и давност.
//
// Правила (КТ):
// - полагаемият отпуск за годината е leave_per_year работни дни (поне 20, чл. 155); в годината на постъпване и на
//   напускане е пропорционален на времето по договора (по календарни дни, закръглен до цял ден);
// - използваният отпуск се приспада първо от най-старата година, която не е погасена по давност;
// - давност (чл. 176а): отпускът за дадена година се погасява след 2 години от края на тази година,
//   т.е. отпускът за 2024 г. може да се ползва до 31.12.2026 г.;
// - leave_carry: неизползван отпуск от години преди програмата, въведен при започване (за година leave_carry_year).
// ОПРОСТЕНО: не се следи правото на отпуск след 8 месеца стаж при първо постъпване (чл. 155, ал. 2) и отлагането по чл. 176.
import { workdaysBetween } from "./payroll.ts";

export type LeaveEmp = { start_date: string; end_date?: string | null; leave_per_year: number; leave_carry?: number | null; leave_carry_year?: number | null };
export type TakenLeave = { date_from: string; date_to: string };
export type LeaveYear = { year: number; entitled: number; used: number; left: number; expires: string; expired: boolean };

const daysIn = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5) + 1;

/** Полагаем отпуск за година (пропорционално в годините на постъпване и напускане). */
export function entitledFor(e: LeaveEmp, y: number): number {
  const ys = `${y}-01-01`, ye = `${y}-12-31`;
  const from = e.start_date > ys ? e.start_date : ys;
  const to = e.end_date && e.end_date < ye ? e.end_date : ye;
  if (from > to) return 0;
  const d = dayDiff(from, to);
  return d >= daysIn(y) ? e.leave_per_year : Math.round((e.leave_per_year * d) / daysIn(y));
}

/** Разбивка по години до датата asOf (включително). Ползваният отпуск се разпределя от най-старата неизтекла година. */
export function leaveBalance(e: LeaveEmp, taken: TakenLeave[], asOf: string): { years: LeaveYear[]; left: number; expired: number } {
  const y0 = Number(e.start_date.slice(0, 4)), yN = Number((e.end_date && e.end_date < asOf ? e.end_date : asOf).slice(0, 4));
  const map = new Map<number, LeaveYear>();
  const add = (y: number, n: number) => {
    const r = map.get(y) ?? { year: y, entitled: 0, used: 0, left: 0, expires: `${y + 2}-12-31`, expired: false };
    r.entitled += n; map.set(y, r);
  };
  if (e.leave_carry && e.leave_carry > 0) add(e.leave_carry_year ?? y0 - 1, e.leave_carry);
  for (let y = y0; y <= yN; y++) add(y, entitledFor(e, y));
  // ползване по ред на датите: всеки ден се взема от най-старата година, валидна към деня на ползване
  const days: string[] = [];
  for (const l of taken) {
    for (let d = new Date(l.date_from + "T00:00:00Z"); d <= new Date(l.date_to + "T00:00:00Z"); d = new Date(d.getTime() + 864e5)) {
      const s = d.toISOString().slice(0, 10);
      if (workdaysBetween(s, s)) days.push(s);
    }
  }
  days.sort();
  const years = [...map.values()].sort((a, b) => a.year - b.year);
  let over = 0;
  for (const d of days) {
    const ty = Number(d.slice(0, 4));
    const src = years.find((r) => r.year <= ty && r.expires >= d && r.entitled - r.used > 0);
    if (src) src.used++; else over++;
  }
  // ползване над полагаемото (авансово) се показва като отрицателен остатък на текущата година
  if (over && years.length) years[years.length - 1].used += over;
  let left = 0, expired = 0;
  for (const r of years) {
    r.left = r.entitled - r.used;
    r.expired = r.expires < asOf;
    if (r.expired) { if (r.left > 0) expired += r.left; }
    else left += r.left;
  }
  return { years, left, expired };
}
