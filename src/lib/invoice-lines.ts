// Редове на фактура: изчисления, обобщение и осчетоводяване.
// Чист модул без база, за да се ползва и от сървъра, и от формата.
import { EXPENSE_CATS, INCOME_CATS } from "./accounts.ts";

/** Основание за 0% или без ДДС. */
export type VatReason = "vod" | "export" | "other0" | "exempt" | "nonreg";
export const VAT_REASONS: { key: VatReason; label: string; basis: string }[] = [
  { key: "vod", label: "Доставка в ЕС (ВОД)", basis: "чл. 53, ал. 1 ЗДДС" },
  { key: "export", label: "Износ извън ЕС", basis: "чл. 28 ЗДДС" },
  { key: "other0", label: "Друга доставка с 0%", basis: "" },
  { key: "exempt", label: "Освободена доставка", basis: "чл. 39–50 ЗДДС" },
  { key: "nonreg", label: "Фирмата не е регистрирана по ДДС", basis: "чл. 113, ал. 9 ЗДДС" },
];
export const reasonBasis = (r?: string | null) => VAT_REASONS.find((x) => x.key === r)?.basis ?? "";

/** Вид документ. */
export type DocType = "invoice" | "credit" | "debit";
export const DOC_LABEL: Record<DocType, string> & Record<string, string> = { invoice: "Фактура", credit: "Кредитно известие", debit: "Дебитно известие", customs: "Митническа декларация (внос)" };
/** Код по Приложение 12: 01 фактура, 02 дебитно, 03 кредитно, 09 протокол. */
export const DOC_CODE: Record<DocType, string> = { invoice: "01", credit: "03", debit: "02" };

/** Самоначисляване при покупка от ЕС. */
export type RcType = "vop" | "services" | "163a";
export const RC_LABEL: Record<RcType, string> = { vop: "Покупка на стоки от ЕС (ВОП, чл. 84 ЗДДС)", services: "Услуги от ЕС (чл. 82, ал. 2 ЗДДС)", "163a": "Отпадъци, скрап или зърно от фирма в България (чл. 163а ЗДДС)" };
/** Самоначисляване при покупка от ЕС (ВОП и услуги) и вътрешно обратно начисляване (чл. 163а, доставчик от България). */
export const RC_EU: RcType[] = ["vop", "services"];
/** Аванс: редът с вид „advance“ може да е с отрицателна цена (приспадане на аванса в окончателната фактура). */
export const ADVANCE_CAT = "advance";

export type LineIn = { description: string; unit: string; qty: number; price: number; vat_rate: number; vat_reason: VatReason | null; category: string;
  /** Артикул от склада (за автоматично изписване) и търговска отстъпка в проценти от цената на реда. */
  item_id?: number | null; discount?: number };
export type Line = LineIn & { net: number; vat: number };

export const lineNet = (qty: number, price: number) => Math.round(qty * price);

/** Изчислява основа и ДДС на всеки ред. sign = -1 за кредитно известие. */
export function calcLines(lines: LineIn[], sign: 1 | -1 = 1): Line[] {
  return lines.map((l) => {
    const base = l.category === ADVANCE_CAT ? lineNet(l.qty, l.price) : Math.abs(lineNet(l.qty, l.price));
    const d = Math.min(100, Math.max(0, l.discount ?? 0));
    const net = sign * Math.round(d ? (base * (100 - d)) / 100 : base);
    // закръгляне симетрично спрямо нулата: кредитното известие и приспаднатият аванс обръщат точно сумите на оригинала
    const vat = Math.sign(net) * Math.round((Math.abs(net) * l.vat_rate) / 100);
    return { ...l, vat_reason: l.vat_rate === 0 ? l.vat_reason ?? "other0" : null, net, vat };
  });
}

/** Обобщение за таблицата invoices (за съвместимост с дневниците, банката и списъците). */
export function summarize(lines: Line[]) {
  const net = lines.reduce((s, l) => s + l.net, 0), vat = lines.reduce((s, l) => s + l.vat, 0);
  const biggest = [...lines].sort((a, b) => Math.abs(b.net) - Math.abs(a.net))[0];
  return {
    net, vat,
    vatRate: biggest?.vat_rate ?? 20,
    category: biggest?.category ?? "",
    vatReason: lines.find((l) => l.vat_rate === 0)?.vat_reason ?? null,
    description: lines.length === 1 ? lines[0].description : `${biggest?.description ?? ""}${lines.length > 1 ? ` и още ${lines.length - 1}` : ""}`,
  };
}

type P = [string, number, number];

/** Сметки за осчетоводяване: сумира по вид (сметка) и ставка; отрицателните суми се обръщат в другата колона. */
export function postingLines(kind: "out" | "in", lines: Line[], reverseCharge = false): P[] {
  const byAcc = new Map<string, number>();
  const add = (acc: string, n: number) => byAcc.set(acc, (byAcc.get(acc) ?? 0) + n);
  let vat = 0, net = 0;
  for (const l of lines) {
    const acc = kind === "out"
      ? INCOME_CATS.find((c) => c.key === l.category)?.account ?? "702"
      : EXPENSE_CATS.find((c) => c.key === l.category)?.account ?? "609";
    add(acc, l.net); net += l.net; vat += l.vat;
  }
  const out: P[] = [];
  if (kind === "out") {
    out.push(["411", net + vat, 0]);
    for (const [acc, n] of byAcc) out.push([acc, 0, n]);
    out.push(["4532", 0, vat]);
  } else if (reverseCharge) {
    // Самоначисляване: ДДС се начислява (4532) и едновременно се приспада (4531). На доставчика се дължи само основата.
    for (const [acc, n] of byAcc) out.push([acc, n, 0]);
    out.push(["4531", vat, 0], ["401", 0, net], ["4532", 0, vat]);
  } else {
    for (const [acc, n] of byAcc) out.push([acc, n, 0]);
    out.push(["4531", vat, 0], ["401", 0, net + vat]);
  }
  return out.map(([a, d, c]) => {
    const v = d - c;
    return (v >= 0 ? [a, v, 0] : [a, 0, -v]) as P;
  }).filter(([, d, c]) => d || c);
}

/** Чете редове от FormData: полета line_desc, line_unit, line_qty, line_price, line_rate, line_reason, line_cat (повтарят се). */
export function linesFromForm(fd: FormData, defaults: { category: string; rate?: number; reason?: VatReason | null }): LineIn[] {
  const all = (k: string) => fd.getAll(k).map((v) => String(v ?? "").trim());
  const itemIds = all("line_item"), discs = all("line_disc");
  const desc = all("line_desc"), unit = all("line_unit"), qty = all("line_qty"), price = all("line_price"), rate = all("line_rate"), reason = all("line_reason"), cat = all("line_cat");
  const num = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0;
  const out: LineIn[] = [];
  for (let i = 0; i < desc.length; i++) {
    const p = Math.round(num(price[i] ?? "") * 100), q = num(qty[i] ?? "") || 1;
    if (!desc[i] && !p) continue;
    const r = defaults.rate ?? (Number(rate[i]) || 0);
    out.push({
      description: desc[i] || "—", unit: unit[i] || "бр.", qty: q, price: p,
      vat_rate: [20, 9, 0].includes(r) ? r : 20,
      vat_reason: r === 0 ? ((defaults.reason ?? reason[i] ?? "other0") as VatReason) : null,
      category: cat[i] || defaults.category,
      item_id: Number(itemIds[i]) > 0 ? Number(itemIds[i]) : null,
      discount: Math.min(100, Math.max(0, parseFloat((discs[i] ?? "").replace(",", ".")) || 0)),
    });
  }
  return out;
}
