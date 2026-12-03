const amountFormatter = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Форматиране за визуализация; стойностите са в стотинки/центове. */
export const amount = (cents: number) => amountFormatter.format(cents / 100).replace(/,/g, " ");
export const money = (cents: number) => `${amount(cents)} €`;

/** Днешната дата (ГГГГ-ММ-ДД) по българско време. APP_TODAY=2026-11-27 я фиксира (за демо и тестове). */
export function todayIso(): string {
  const fixed = typeof process !== "undefined" ? process.env.APP_TODAY : undefined;
  if (fixed && /^\d{4}-\d{2}-\d{2}$/.test(fixed)) return fixed;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Sofia" }).format(new Date());
}
export const addDaysIso = (iso: string, n: number) => new Date(new Date(iso + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);
const todayDate = () => new Date(todayIso() + "T12:00:00");
const months = ["яну", "фев", "мар", "апр", "май", "юни", "юли", "авг", "сеп", "окт", "ное", "дек"];
const monthsFull = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
export const shortDate = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${months[d.getMonth()]}`; };
export const longDate = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${monthsFull[d.getMonth()]} ${d.getFullYear()}`; };
export const monthName = (m: number) => monthsFull[m];
export const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - todayDate().getTime()) / 864e5);
export const daysLabel = (n: number) => n < 0 ? `просрочено с ${-n} ${-n === 1 ? "ден" : "дни"}` : n === 0 ? "днес" : n === 1 ? "утре" : `след ${n} дни`;
