// Общи редове за фиш за заплата: ползват се от страницата за печат и от имейла
import type { MonthLine } from "./payroll";

export function slipRows(l: MonthLine): [string, number, boolean?][] {
  const adj = l.gross - l.bonus - l.contract - l.classAmt;
  return [
    ["Основна заплата по договор", l.contract],
    ...(l.classAmt ? [[`Допълнително възнаграждение за стаж (${l.classYears} г.)`, l.classAmt] as [string, number]] : []),
    ...(adj ? [["Корекция за неотработени дни", adj] as [string, number]] : []),
    ...(l.bonus ? [["Бонуси, премии, извънреден и нощен труд", l.bonus] as [string, number]] : []),
    ["Брутно възнаграждение", l.gross, true],
    [l.contractType === "management" ? "ДОО (пенсия, общо заболяване)" : "ДОО (пенсия, общо заболяване, безработица)", -l.empDoo],
    ["ДЗПО (втора пенсия)", -l.empDzpo],
    ["Здравно осигуряване", -l.empZo],
    ["Данък общ доход 10%", -(l.tax - (l.taxAdj ?? 0))],
    ...(l.taxAdj ? [["Корекция от годишното преизчисляване на данъка", -l.taxAdj] as [string, number]] : []),
    ...(l.sickEmployer ? [["Болничен за сметка на работодателя (70%)", l.sickEmployer] as [string, number]] : []),
    ...(l.deductions ? [["Удръжки", -l.deductions] as [string, number]] : []),
    ...(l.advance ? [["Изплатен аванс", -l.advance] as [string, number]] : []),
    ...(l.inKind ? [["Дадено в натура (ваучери и др.)", -l.inKind] as [string, number]] : []),
    ["Сума за получаване", l.payable, true],
  ];
}

const eur = (c: number) => `${c < 0 ? "−" : ""}${(Math.abs(c) / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slipText(company: string, name: string, period: string, l: MonthLine) {
  return [`Фиш за работна заплата – ${period}`, `${company}`, `Служител: ${name}`, `Работни дни / отработени: ${l.workdays} / ${l.worked}`, "",
    ...slipRows(l).map(([k, v]) => `${k}: ${eur(v)}`)].join("\n");
}

export function slipHtml(company: string, eik: string, name: string, role: string, period: string, l: MonthLine) {
  const rows = slipRows(l).map(([k, v, b]) => `<tr${b ? ' style="font-weight:600;border-top:1px solid #e2e8f0"' : ""}><td style="padding:6px 0">${esc(k)}</td><td style="padding:6px 0;text-align:right">${eur(v)}</td></tr>`).join("");
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:560px;color:#0f172a">
<p style="font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin:0">Фиш за работна заплата</p>
<h2 style="margin:4px 0 12px">${esc(period)}</h2>
<p style="margin:0 0 12px;font-size:14px"><b>${esc(company)}</b>, ЕИК ${esc(eik)}<br>${esc(name)}, ${esc(role)}<br>Работни дни / отработени: ${l.workdays} / ${l.worked}${l.note && l.note !== "пълен месец" ? `<br>${esc(l.note)}` : ""}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>
<p style="font-size:12px;color:#64748b;margin-top:16px">Осигурителен доход: ${eur(l.base)}. Писмото е изпратено автоматично от счетоводната програма.</p></div>`;
}
