// Файлове за подаване на ДДС към НАП: DEKLAR.TXT, PRODAGBI.TXT, POKUPKI.TXT (Приложение № 12 ППЗДДС) и VIES.TXT (Приложение № 15).
// Източник на формата: /mnt/project-files/accounting-prototype/nap-specs.md (раздел 1).
// Увереност: оформлението на DEKLAR/PRODAGBI/POKUPKI е [x3] (три вторични източника съвпадат, позициите са проверени
// върху реално подадени файлове); VIES е [x2]. Официалният текст НЕ е четен директно. Преди подаване файловете
// трябва да се проверят с програмата на НАП „Дневници по ЗДДС“.
import type { VatMonth } from "./vat";
import { amt, cp1251Safe, ddmmyyyy } from "./nap-common";

export type VatCompany = { vat_no: string; eik: string; name: string; address: string; manager: string; accountant: string };
export type ViesSubmitter = { egn: string; name: string; city: string; postcode: string; address: string; role: "A" | "R" };

const CRLF = "\r\n";
/** Текстово поле: подравнено вляво, допълнено с интервали, отрязано до ширината. */
const T = (s: string | null | undefined, w: number) => cp1251Safe(String(s ?? "").replace(/[\r\n]+/g, " ")).slice(0, w).padEnd(w, " ");
/** Сума: подравнена вдясно, без водещи нули; нулата се пише като празно (както в подадени файлове) или "0.00". */
const A = (c: number, w: number, zero: "blank" | "0.00" = "blank") => (c === 0 && zero === "blank" ? "" : amt(c)).padStart(w, " ");
/** Цяло число: подравнено вдясно. */
const N = (n: number | string, w: number) => String(n).padStart(w, " ");

export const vatId = (c: { vat_no: string; eik: string }) => {
  const v = (c.vat_no || c.eik || "").replace(/\s/g, "").toUpperCase();
  return /^\d+$/.test(v) ? `BG${v}` : v;
};
/** ИН на контрагента: ДДС номер или ЕИК/ЕГН; без идентификатор се пишат 15 деветки [x2]. */
const partyIn = (s: string) => (s.replace(/\s/g, "") || "999999999999999");
const period = (y: number, m: number) => `${y}${String(m).padStart(2, "0")}`;

// ---------- DEKLAR.TXT: един запис от 590 знака ----------
export function deklarTxt(v: VatMonth, c: VatCompany): string {
  const d = (k: string) => v.decl[k] ?? 0;
  // 01-12 включва и ДО по чл. 82, ал. 2–6 (протоколи); vatMonth ги събира в c12.
  const coefUsed = d("01-42") !== 0 || v.coef < 1;
  const z = (k: string) => A(d(k), 15, "0.00");
  const rec = [
    T(vatId(c), 15), T(c.name, 50), T(period(v.year, v.month), 6), T(c.accountant || c.manager, 50),
    N(v.sales.length, 15), N(v.purchases.length, 15),
    z("01-01"), z("01-20"), z("01-11"), z("01-21"), z("01-12"), z("01-22"), A(0, 15, "0.00") /* 01-23 лични нужди */, z("01-13"), z("01-24"),
    z("01-14"), z("01-15"), z("01-16"), A(0, 15, "0.00") /* 01-17 */, A(0, 15, "0.00") /* 01-18 */, z("01-19"),
    z("01-30"), z("01-31"), z("01-41"), z("01-32"), z("01-42"), z("01-43"),
    (coefUsed ? v.coef.toFixed(2) : "").padStart(4, " ") /* 01-33, 4 знака */,
    z("01-40"), z("01-50"), z("01-60"),
    A(0, 15, "0.00") /* 01-70 приспаднат по чл. 92, ал. 1 */,
    z("01-50") /* 01-71 внесен ефективно = 01-50 (така е в подадените файлове, [1]) */,
    z("01-60") /* 01-80 за възстановяване по чл. 92, ал. 1 (общият ред; допускане) */,
    A(0, 15, "0.00"), A(0, 15, "0.00"),
  ].join("");
  if (rec.length !== 590) throw new Error(`DEKLAR: дължина ${rec.length} вместо 590`);
  return rec + CRLF;
}

// ---------- PRODAGBI.TXT: 424 знака на документ ----------
/** rcServices: id-та на протоколите за услуги от ЕС (чл. 82, ал. 2) — те отиват в 02-26 вместо 02-12. */
export function prodagbiTxt(v: VatMonth, c: VatCompany, rcServices: Set<number>): string {
  return v.sales.map((s) => {
    const isSvc = s.docType === "09" && rcServices.has(s.invoiceId);
    const c12 = isSvc ? 0 : s.c12, c26 = isSvc ? s.c12 : 0;
    const rec = [
      T(vatId(c), 15), T(period(v.year, v.month), 6), N("", 4), N(s.seq, 15), T(s.docType, 2), T(s.number, 20), T(ddmmyyyy(s.date), 10),
      T(partyIn(s.partyId), 15), T(s.partyName, 50), T(s.description, 30),
      A(s.c10, 15), A(s.c20, 15), A(s.c11, 15), A(s.c21, 15), A(c12, 15), A(c26, 15), A(s.c22, 15), A(0, 15) /* 02-23 */,
      A(s.c13, 15), A(s.c24, 15), A(s.c14, 15), A(s.c15, 15), A(s.c16, 15), A(0, 15) /* 02-17 */, A(0, 15) /* 02-18 */, A(s.c19, 15),
      A(0, 15) /* 02-25 тристранна */, T("", 2) /* 02-27 */,
    ].join("");
    if (rec.length !== 424) throw new Error(`PRODAGBI: дължина ${rec.length} вместо 424`);
    return rec + CRLF;
  }).join("");
}

// ---------- POKUPKI.TXT: 274 знака на документ ----------
export function pokupkiTxt(v: VatMonth, c: VatCompany): string {
  return v.purchases.map((p) => {
    const rec = [
      T(vatId(c), 15), T(period(v.year, v.month), 6), N("", 4), N(p.seq, 15), T(p.docType, 2), T(p.number, 20), T(ddmmyyyy(p.date), 10),
      T(partyIn(p.partyId), 15), T(p.partyName, 50), T(p.description, 30),
      A(p.c30, 15), A(p.c31, 15), A(p.c41, 15), A(p.c32, 15), A(p.c42, 15), A(0, 15) /* 03-43 */, A(0, 15) /* 03-44 */, T("", 2) /* 03-45 */,
    ].join("");
    if (rec.length !== 274) throw new Error(`POKUPKI: дължина ${rec.length} вместо 274`);
    return rec + CRLF;
  }).join("");
}

// ---------- VIES.TXT (Приложение № 15) [x2] ----------
const V = (c: number, w: number) => amt(c).padStart(w, " ");
export function viesTxt(v: VatMonth, c: VatCompany, sub: ViesSubmitter): string {
  const per = `${String(v.month).padStart(2, "0")}/${v.year}`;
  const vin = (s: string) => { const x = s.replace(/\s/g, "").toUpperCase(); return x.startsWith("GR") ? "EL" + x.slice(2) : x; };
  const total = v.vies.reduce((t, r) => t + r.base, 0);
  const recs = [
    "VHR" + per + N(v.vies.length, 5),
    "VDR" + T(sub.egn, 15) + T(sub.name, 150) + T(sub.city, 50) + T(sub.postcode, 4) + T(sub.address, 150) + T(sub.role, 1),
    "VTR" + T(vatId(c), 15) + T(c.name, 150) + T(c.address, 200),
    "TTR" + V(total, 12) + V(total, 12),
    ...v.vies.map((r, i) => "VIR" + N(i + 1, 5) + T(vin(r.vin), 15) + V(r.base, 12) + V(0, 12) + V(0, 12) + T("", 7)),
  ];
  const widths: Record<string, number> = { VHR: 15, VDR: 373, VTR: 368, TTR: 27, VIR: 66 };
  for (const r of recs) if (r.length !== widths[r.slice(0, 3)]) throw new Error(`VIES ${r.slice(0, 3)}: дължина ${r.length}`);
  return recs.join(CRLF) + CRLF;
}
