// Типовете на бланката (без сървърен код, за да се ползват и в прегледа в браузъра).

export type LetterheadStyle = "classic" | "center" | "band";

export type Letterhead = {
  enabled: boolean;
  style: LetterheadStyle;
  color: string;            // основен цвят, #rrggbb
  logo: string;             // data:image/... или ""
  stamp: string;            // печат на фирмата
  signature: string;        // подпис на управителя
  web: string;
  slogan: string;           // ред под името (по желание)
  footer: string;           // свободен текст в долния колонтитул
  show: { eik: boolean; vat: boolean; address: boolean; phone: boolean; email: boolean; web: boolean; iban: boolean; pages: boolean };
  stampOn: boolean;         // слага печат и подпис на фактури, ордери и договори
};

export type LetterheadCompany = { name: string; eik: string; vat_no: string; address: string; phone: string; email: string; iban: string; bank: string; manager: string };
export type LetterheadView = Letterhead & { company: LetterheadCompany };

export const DEFAULT_LETTERHEAD: Letterhead = {
  enabled: false, style: "classic", color: "#047857", logo: "", stamp: "", signature: "", web: "", slogan: "", footer: "",
  show: { eik: true, vat: true, address: true, phone: true, email: true, web: true, iban: true, pages: true },
  stampOn: false,
};

export const STYLE_NAMES: Record<LetterheadStyle, string> = { classic: "Класическа", center: "Центрирана", band: "Цветна лента" };

export const PALETTE = ["#047857", "#0f766e", "#1d4ed8", "#4338ca", "#7c3aed", "#be123c", "#b45309", "#334155", "#0f172a"];

export const validColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_LETTERHEAD.color);

/** Редът в долния колонтитул (за печат, PDF и Word). */
export function footerLine(v: LetterheadView) {
  const c = v.company, s = v.show;
  const parts = [c.name];
  if (s.address && c.address) parts.push(c.address);
  if (s.iban && c.iban) parts.push(`IBAN ${c.iban}${c.bank ? ` (${c.bank})` : ""}`);
  return [parts.filter(Boolean).join(" · "), v.footer.trim()].filter(Boolean).join(" · ");
}

/** Данните под името на фирмата, по групи. */
export function contactLines(v: LetterheadView) {
  const c = v.company, s = v.show;
  const ids = [s.eik && c.eik ? `ЕИК ${c.eik}` : "", s.vat && c.vat_no ? `ДДС № ${c.vat_no}` : ""].filter(Boolean);
  const contact = [s.phone && c.phone ? `тел. ${c.phone}` : "", s.email && c.email ? c.email : "", s.web && v.web ? v.web : ""].filter(Boolean);
  return { ids, address: s.address ? c.address : "", contact };
}
