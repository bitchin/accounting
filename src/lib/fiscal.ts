// Отчет от касов апарат (фискално устройство): сметките за месеца от периодичния отчет.
// Чисти функции без база, за да се ползват и в браузъра, и в тестовете.

/** Данъчните групи на фискалните устройства в България (Наредба Н-18). */
export const FISCAL_GROUPS = [
  { key: "a", label: "А", rate: 0, hint: "освободени и необлагаеми продажби (0%)" },
  { key: "b", label: "Б", rate: 20, hint: "стандартна ставка 20%" },
  { key: "v", label: "В", rate: 20, hint: "течни горива през ФУ на бензиностанция, 20%" },
  { key: "g", label: "Г", rate: 9, hint: "намалена ставка 9%" },
] as const;
export type GroupKey = (typeof FISCAL_GROUPS)[number]["key"];

/** Суми в евроцентове: оборот (с ДДС) и ДДС по групи, и сторно по групи. */
export type FiscalAmounts = {
  turnover: Record<GroupKey, number>; vat: Record<GroupKey, number>;
  sTurnover: Record<GroupKey, number>; sVat: Record<GroupKey, number>;
  /** Продажби, за които има и фактура (вече са в дневника): основа и ДДС, при 20%. */
  invoicedBase: number; invoicedVat: number;
  /** Платено с карта (Дт 4981 до превода от терминала; преводът в банката го закрива); останалото е в брой (Дт 501). */
  card: number;
  /** Платено през платформи за доставка (Bolt, Glovo, Wolt): Дт 4982, докато платформата преведе парите (без комисионната си). */
  platform?: number;
  /** true: сумата за платформите е въведена на ръка. Иначе се смята сама: преводите от платформите в банката + удържаните им фактури за периода. */
  platformManual?: boolean;
  /** Издадените фактури, за които има и касов бон: сумите им са в оборота на касата и се изваждат оттам. */
  invoiceIds?: number[];
};

export const REVENUE_ACCOUNTS = [
  ["704", "Продажба на стоки"],
  ["703", "Услуги (заведение, ремонт и др.)"],
  ["702", "Продажба на продукция"],
  ["709", "Други приходи"],
] as const;

export const zeroGroups = (): Record<GroupKey, number> => ({ a: 0, b: 0, v: 0, g: 0 });

/** Нетните суми след сторното и приспадането на фактурираното, разделени като в дневника за продажби. */
export function fiscalTotals(x: FiscalAmounts) {
  const net = (k: GroupKey) => ({ gross: x.turnover[k] - x.sTurnover[k], vat: x.vat[k] - x.sVat[k] });
  const a = net("a"), b = net("b"), v = net("v"), g = net("g");
  // кл. 11/21: 20% (групи Б и В) без продажбите по фактури; кл. 13/24: 9%; кл. 19: освободени
  const base20 = b.gross - b.vat + v.gross - v.vat - x.invoicedBase, vat20 = b.vat + v.vat - x.invoicedVat;
  const base9 = g.gross - g.vat, vat9 = g.vat;
  const exempt = a.gross - a.vat; // при група А ДДС е 0
  const base = base20 + base9 + exempt, vat = vat20 + vat9;
  const total = base + vat;
  const platform = x.platform ?? 0;
  const cash = total - x.card - platform;
  return { base20, vat20, base9, vat9, exempt, base, vat, total, cash, card: x.card, platform };
}

/** Проверки преди записа: на езика на собственика. */
export function fiscalProblems(x: FiscalAmounts, period: { from: string; to: string }): string[] {
  const t = fiscalTotals(x), out: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.from) || !/^\d{4}-\d{2}-\d{2}$/.test(period.to)) out.push("Попълнете периода на отчета (от – до).");
  else if (period.from > period.to) out.push("Началото на периода е след края му.");
  else if (period.from.slice(0, 7) !== period.to.slice(0, 7)) out.push("Отчетът трябва да е за един месец (ДДС се води по месеци). Разпечатайте отделен периодичен отчет за всеки месец.");
  if (t.total <= 0) out.push("Сумата на продажбите след сторното е нула или отрицателна.");
  if (t.base20 < 0 || t.vat20 < 0) out.push("Продажбите по фактури са повече от оборота на касовия апарат по 20%.");
  if (x.card < 0 || x.card > t.total) out.push("Платеното с карта трябва да е между 0 и общата сума.");
  if (t.platform < 0 || x.card + t.platform > t.total) out.push("Платеното с карта и през платформите заедно не може да е повече от общата сума.");
  for (const g of FISCAL_GROUPS) {
    if (!g.rate) continue;
    const gross = x.turnover[g.key] - x.sTurnover[g.key], vat = x.vat[g.key] - x.sVat[g.key];
    const expected = Math.round((gross * g.rate) / (100 + g.rate));
    // касовият апарат смята ДДС по всеки бон, затова е допустима малка разлика (до 0,1%)
    if (gross > 0 && Math.abs(vat - expected) > Math.max(100, Math.round(gross / 1000))) out.push(`ДДС в група ${g.label} (${(vat / 100).toFixed(2)}) не отговаря на оборота: очаква се около ${(expected / 100).toFixed(2)}. Проверете цифрите.`);
  }
  return out;
}
