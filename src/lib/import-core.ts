// Импорт от други програми (Microinvest, Ажур, Бизнес Навигатор, Excel): разчитане на CSV, съпоставяне на колони и проверка.
// Работи и в браузъра (за преглед), и на сървъра (повторна проверка преди запис).

export type ImportKind = "opening" | "parties" | "invoices" | "items";
type Field = { key: string; label: string; required?: boolean; aliases: string[] };

export const FIELDS: Record<ImportKind, Field[]> = {
  opening: [
    { key: "code", label: "Сметка (код)", required: true, aliases: ["сметка", "код", "account", "code", "номер", "сч"] },
    { key: "name", label: "Име на сметката", aliases: ["име", "наименование", "name", "сметка име"] },
    { key: "debit", label: "Дебитно салдо", aliases: ["дебит", "дт", "debit", "крайно салдо дебит", "салдо дебит", "дебитно салдо", "кс дт", "салдо дт"] },
    { key: "credit", label: "Кредитно салдо", aliases: ["кредит", "кт", "credit", "крайно салдо кредит", "салдо кредит", "кредитно салдо", "кс кт", "салдо кт"] },
  ],
  parties: [
    { key: "name", label: "Име", required: true, aliases: ["име", "наименование", "фирма", "контрагент", "name", "партньор", "клиент"] },
    { key: "eik", label: "ЕИК / БУЛСТАТ", aliases: ["еик", "булстат", "eik", "bulstat", "идентификационен", "ид номер"] },
    { key: "vat_no", label: "ДДС номер", aliases: ["ддс", "ддс номер", "vat", "vat no", "ин по ддс", "идентификационен номер по ддс"] },
    { key: "country", label: "Държава", aliases: ["държава", "country", "страна"] },
    { key: "address", label: "Град / адрес", aliases: ["адрес", "град", "address", "city", "населено място", "седалище"] },
  ],
  invoices: [
    { key: "kind", label: "Вид (продажба/покупка)", required: true, aliases: ["вид", "тип", "kind", "дневник", "продажба/покупка"] },
    { key: "number", label: "Номер", required: true, aliases: ["номер", "№", "number", "фактура", "документ", "номер документ"] },
    { key: "date", label: "Дата", required: true, aliases: ["дата", "date", "дата на документ", "дата издаване"] },
    { key: "due", label: "Падеж", aliases: ["падеж", "срок", "due", "срок за плащане"] },
    { key: "party", label: "Контрагент (име)", aliases: ["контрагент", "партньор", "клиент", "доставчик", "име", "party"] },
    { key: "eik", label: "ЕИК на контрагента", aliases: ["еик", "булстат", "eik", "ид номер"] },
    { key: "net", label: "Данъчна основа", required: true, aliases: ["основа", "данъчна основа", "net", "сума без ддс", "стойност"] },
    { key: "vat", label: "ДДС", aliases: ["ддс", "vat", "начислен ддс", "сума ддс"] },
    { key: "description", label: "Описание", aliases: ["описание", "предмет", "description", "основание"] },
  ],
  items: [
    { key: "code", label: "Код", required: true, aliases: ["код", "code", "артикул код", "номенклатурен номер"] },
    { key: "name", label: "Наименование", required: true, aliases: ["име", "наименование", "name", "артикул", "стока"] },
    { key: "unit", label: "Мярка", aliases: ["мярка", "м-ка", "unit", "ед. мярка", "мерна единица"] },
    { key: "type", label: "Вид (стока/материал/продукция)", aliases: ["вид", "тип", "type", "група"] },
    { key: "qty", label: "Количество", aliases: ["количество", "наличност", "qty", "кол-во", "кол."] },
    { key: "cost", label: "Доставна цена", aliases: ["доставна цена", "себестойност", "цена доставка", "cost", "средна цена"] },
    { key: "price", label: "Продажна цена", aliases: ["продажна цена", "цена", "price", "цена продажба"] },
  ],
};

export const KIND_LABEL: Record<ImportKind, string> = { opening: "Начални салда", parties: "Клиенти и доставчици", invoices: "Фактури", items: "Стоки и материали" };

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const first = t.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const sep = [";", "\t", ",", "|"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && cur === "") q = true;
    else if (ch === sep) { row.push(cur.trim()); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; row.push(cur.trim()); if (row.some((c) => c)) rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  row.push(cur.trim()); if (row.some((c) => c)) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/["'.:]/g, "").replace(/\s+/g, " ").trim();
/** Автоматично съпоставяне: за всяко поле индекс на колоната или -1. */
export function autoMap(kind: ImportKind, header: string[]): Record<string, number> {
  const h = header.map(norm), out: Record<string, number> = {}, used = new Set<number>();
  for (const f of FIELDS[kind]) {
    let idx = h.findIndex((x, i) => !used.has(i) && f.aliases.some((a) => x === a));
    if (idx < 0) idx = h.findIndex((x, i) => !used.has(i) && f.aliases.some((a) => a.length > 2 && x.includes(a)));
    out[f.key] = idx; if (idx >= 0) used.add(idx);
  }
  return out;
}

export const cents = (v: string | undefined) => centsRaw(v);
function centsRaw(v: string | undefined): number | null {
  let s = String(v ?? "").replace(/[\s ]|EUR|BGN|лв\.?|€/gi, "");
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s); if (neg) s = s.slice(1, -1);
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : null;
}
function qtyNum(v: string | undefined): number | null {
  const s = String(v ?? "").replace(/\s/g, "").replace(",", ".");
  if (!s) return 0;
  const n = Number(s); return Number.isFinite(n) ? n : null;
}
export function isoDate(v: string | undefined): string | null {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
}
/** Аналитичните сметки (напр. 411/1, 503.2) се събират в синтетичната (411, 503). */
export const synth = (code: string) => (String(code).trim().match(/^\d{3,4}/)?.[0] ?? "");

export type Opening = { code: string; name: string; debit: number; credit: number };
export type Party = { name: string; eik: string; vat_no: string; country: string; address: string };
export type InvoiceIn = { kind: "out" | "in"; number: string; date: string; due: string; party: string; eik: string; net: number; vat: number; rate: number; description: string };
export type ItemIn = { code: string; name: string; unit: string; type: "goods" | "material" | "product"; qty: number; cost: number; price: number };
export type Checked<T> = { row: number; value?: T; errors: string[] };

const cell = (r: string[], map: Record<string, number>, k: string) => (map[k] >= 0 ? (r[map[k]] ?? "").trim() : "");

/** Фиксиран курс на лева към еврото. Данни от години преди 2026 г. от Ажур, Microinvest и др. са в левове. */
export const BGN_RATE = 1.95583; // същият като BGN_RATE в fx.ts (тук без импорт, за да върви и в тестовете)
export type ImportCurrency = "EUR" | "BGN";
/** Предположение за валутата на файла: надписи „лв“/BGN в клетките или дати преди 01.01.2026 г. */
export function guessCurrency(rows: string[][]): ImportCurrency {
  const sample = rows.slice(0, 200);
  if (sample.some((r) => r.some((c) => /\d\s*(лв\.?|BGN)|(лв\.?|BGN)\s*\d|^(лв\.?|BGN)$/i.test(String(c).trim())))) return "BGN";
  if (sample.some((r) => r.some((c) => /€|\bEUR\b/i.test(String(c))))) return "EUR";
  const dates = sample.flatMap((r) => r.map((c) => isoDate(c)).filter((d): d is string => !!d && /^\d{4}/.test(d)));
  if (dates.length && dates.filter((d) => d < "2026-01-01").length > dates.length / 2) return "BGN";
  return "EUR";
}

export function validate(kind: ImportKind, rows: string[][], map: Record<string, number>, currency: ImportCurrency = "EUR"): Checked<Opening | Party | InvoiceIn | ItemIn>[] {
  // суми в левове: превръщат се в евро по фиксирания курс, закръглени до цент
  const cents = (v: string | undefined) => { const c = centsRaw(v); return c === null || currency === "EUR" ? c : Math.round(c / BGN_RATE); };
  const miss = FIELDS[kind].filter((f) => f.required && !(map[f.key] >= 0)).map((f) => f.label);
  if (miss.length) return [{ row: 0, errors: [`Изберете колона за: ${miss.join(", ")}`] }];
  return rows.map((r, i) => {
    const g = (k: string) => cell(r, map, k);
    const errors: string[] = [];
    const n = i + 2;
    if (kind === "opening") {
      const code = synth(g("code"));
      let d = cents(g("debit")), c = cents(g("credit"));
      if (!code) errors.push("няма валиден код на сметка");
      if (d === null || c === null) errors.push("сумата не е число");
      d ??= 0; c ??= 0;
      if (d < 0) { c -= d; d = 0; } if (c < 0) { d -= c; c = 0; }
      const net = d - c;
      return { row: n, errors, value: { code, name: g("name"), debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 } };
    }
    if (kind === "parties") {
      const name = g("name"), eik = g("eik").replace(/\s/g, "").replace(/^BG/i, ""), vat = g("vat_no").replace(/\s/g, "").toUpperCase();
      if (!name) errors.push("няма име");
      if (eik && !/^\d{9}(\d{4})?$|^\d{10}$/.test(eik)) errors.push("ЕИК трябва да е 9, 10 или 13 цифри");
      const country = (g("country").toUpperCase().match(/^[A-Z]{2}$/)?.[0]) ?? (vat.match(/^[A-Z]{2}/)?.[0]) ?? (/^(българия|bulgaria)$/i.test(g("country")) || !g("country") ? "BG" : "");
      if (!country) errors.push("държавата трябва да е двубуквен код (BG, DE…)");
      return { row: n, errors, value: { name, eik, vat_no: vat, country: country || "BG", address: g("address") } };
    }
    if (kind === "invoices") {
      const k = norm(g("kind"));
      const kindV = /^(out|sale|продаж|изход|издаден)/.test(k) ? "out" : /^(in|purchase|покуп|вход|получен|доставк)/.test(k) ? "in" : null;
      if (!kindV) errors.push("вид: „продажба“ или „покупка“");
      const date = isoDate(g("date")); if (!date) errors.push("невалидна дата");
      const due = g("due") ? isoDate(g("due")) : date; if (g("due") && !due) errors.push("невалиден падеж");
      const net = cents(g("net")), vat = cents(g("vat"));
      if (net === null || !net) errors.push("основата трябва да е число, различно от 0");
      if (vat === null) errors.push("ДДС трябва да е число");
      const raw = net ? Math.round(((vat ?? 0) / net) * 100) : 0;
      const rate = [20, 9, 0].reduce((b, x) => (Math.abs(x - raw) < Math.abs(b - raw) ? x : b), 20);
      if (net && vat !== null && Math.abs(Math.round((net * rate) / 100) - vat) > Math.max(2, Math.abs(net) * 0.01)) errors.push(`ДДС не отговаря на ставка ${rate}%`);
      if (!g("number")) errors.push("няма номер");
      if (!g("party") && !g("eik")) errors.push("няма контрагент или ЕИК");
      return { row: n, errors, value: { kind: kindV ?? "out", number: g("number"), date: date ?? "", due: due ?? date ?? "", party: g("party"), eik: g("eik").replace(/\D/g, ""), net: net ?? 0, vat: vat ?? 0, rate, description: g("description") } };
    }
    const t = norm(g("type"));
    const type = /матер|суров|material/.test(t) ? "material" : /продук|product|готов/.test(t) ? "product" : "goods";
    const qty = qtyNum(g("qty")), cost = cents(g("cost")), price = cents(g("price"));
    if (!g("code")) errors.push("няма код"); if (!g("name")) errors.push("няма наименование");
    if (qty === null || qty < 0) errors.push("количеството трябва да е положително число");
    if (cost === null || cost < 0) errors.push("невалидна доставна цена");
    if (price === null || price < 0) errors.push("невалидна продажна цена");
    if ((qty ?? 0) > 0 && !(cost && cost > 0)) errors.push("при наличност е нужна доставна цена");
    return { row: n, errors, value: { code: g("code"), name: g("name"), unit: g("unit") || "бр.", type, qty: qty ?? 0, cost: cost ?? 0, price: price ?? 0 } };
  });
}
