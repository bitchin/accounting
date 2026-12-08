import "server-only";
import type { PGlite } from "@electric-sql/pglite";
import { db } from "./db";
import { cashInvoicesQuery } from "./vat-cash-query";
import { fiscalTotals, type FiscalAmounts } from "./fiscal";

type Q = Pick<PGlite, "query">;

// ДДС за месец: дневници, справка-декларация и VIES, изчислени от фактурите.
// Кодовете на колоните са като в Приложение № 12 към ППЗДДС.

export type SaleRow = {
  seq: number; docType: string; number: string; date: string; partyId: string; partyName: string; description: string; invoiceId: number;
  /** Анулиран документ: стои в дневника с нулеви суми, за да няма пропуск в номерацията. */
  annulled?: boolean;
  c10: number; c20: number; c11: number; c21: number; c12: number; c22: number; c13: number; c24: number; c14: number; c15: number; c16: number; c19: number;
  /** Кл. 23: ДДС за доставки за лични нужди (чл. 6, ал. 3 и чл. 9, ал. 3). */
  c23: number;
  /** Протокол без фактура (лични нужди, чл. 79): адрес на документа. */
  link?: string;
};
export type PurchaseRow = {
  seq: number; docType: string; number: string; date: string; partyId: string; partyName: string; description: string; invoiceId: number;
  c30: number; c31: number; c41: number; c32: number; c42: number;
  /** По касова отчетност: отчетена част от документа в месеца. */
  cash?: boolean;
};
export type ViesRow = { vin: string; name: string; base: number };
export type VatMonth = {
  year: number; month: number; sales: SaleRow[]; purchases: PurchaseRow[]; vies: ViesRow[];
  decl: Record<string, number>; payable: number; refundable: number;
  closed: boolean; paid: number; dueDate: string; monthEnded: boolean;
  /** Касова отчетност (чл. 151а), коефициент по чл. 73 и пълният ДДС по покупките (за приключването). */
  cashRegime: boolean; coef: number; purchaseVatFull: number;
};

type Inv = { id: number; kind: "out" | "in"; number: string; date: string; description: string; net: number; vat: number; vat_rate: number; name: string; eik: string | null; vat_no: string | null; country: string;
  doc_type: "invoice" | "credit" | "debit" | "customs"; rc_type: string | null; protocol_no: string | null; partial_credit: boolean };
type Ln = { invoice_id: number; net: number; vat: number; vat_rate: number; vat_reason: string | null };

export const vatDue = (y: number, m: number) => { const n = m === 12 ? [y + 1, 1] : [y, m + 1]; return `${n[0]}-${String(n[1]).padStart(2, "0")}-14`; };
/** 07 = митническа декларация (внос). */
const CODE = { invoice: "01", debit: "02", credit: "03", customs: "07" } as const;

/** При касова отчетност се отлагат само обикновени фактури за доставки в страната (без ЕС, износ, протоколи и внос). */
const DEFERRABLE = `i.doc_type='invoice' and i.rc_type is null and p.country='BG'
  and not exists (select 1 from invoice_lines x where x.invoice_id=i.id and x.vat_reason in ('vod','export'))`;

export async function vatMonth(year: number, month: number, today: string): Promise<VatMonth> {
  return vatMonthQ(await db(), year, month, today);
}

export async function vatMonthQ(pg: Q, year: number, month: number, today: string): Promise<VatMonth> {
  const st = (await pg.query<{ vat_cash: boolean; vat_coef: string | null }>("select vat_cash, vat_coef::text from settings where id=1")).rows[0];
  const cashRegime = !!st?.vat_cash;
  const coef = st?.vat_coef != null ? Number(st.vat_coef) : 1;
  const first = `${year}-${String(month).padStart(2, "0")}-01`, lastD = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const SEL = `select i.id, i.kind, i.number, i.date::text, i.description, i.net, i.vat, i.vat_rate, p.name, p.eik, p.vat_no, p.country, i.doc_type, i.rc_type, i.protocol_no, i.partial_credit
    from invoices i join parties p on p.id=i.party_id`;
  const { rows } = await pg.query<Inv>(`${SEL}
    where i.date between $1 and $2 and i.annulled_at is null ${cashRegime ? `and not (${DEFERRABLE})` : ""} order by i.date, i.id`, [first, lastD]);
  // Касова отчетност: документите, по които има плащане през месеца, с натрупаното платено преди и до края на месеца.
  const cashParts = new Map<number, { before: number; after: number; total: number }>();
  if (cashRegime) {
    const { rows: cr } = await pg.query<Inv & { before: number; upto: number }>(cashInvoicesQuery(SEL, DEFERRABLE), [first, lastD]);
    for (const r of cr) {
      const total = r.net + r.vat;
      if (total <= 0) continue;
      cashParts.set(r.id, { before: Math.min(total, r.before), after: Math.min(total, r.upto), total });
      rows.push(r);
    }
  }
  const ids = rows.map((r) => r.id);
  const { rows: lnRows } = await pg.query<Ln>(`
    select l.invoice_id, l.net, l.vat, l.vat_rate, l.vat_reason from invoice_lines l where l.invoice_id = any($1::int[]) order by l.invoice_id, l.pos`, [ids]);
  const lnBy = new Map<number, Ln[]>();
  for (const l of lnRows) {
    const cp = cashParts.get(l.invoice_id);
    // частта от реда, отчетена този месец: разлика на закръглените натрупани части (сборът по месеци е точно сумата на реда)
    const part = (v: number) => cp ? Math.round((v * cp.after) / cp.total) - Math.round((v * cp.before) / cp.total) : v;
    lnBy.set(l.invoice_id, [...(lnBy.get(l.invoice_id) ?? []), cp ? { ...l, net: part(l.net), vat: part(l.vat) } : l]);
  }
  // Фактура без редове (не би трябвало да има): един ред от обобщението.
  const linesOf = (r: Inv): Ln[] => lnBy.get(r.id) ?? [{ invoice_id: r.id, net: r.net, vat: r.vat, vat_rate: r.vat_rate, vat_reason: r.vat_rate === 0 ? (r.kind === "out" && r.country !== "BG" ? "vod" : "exempt") : null }];
  const pid = (r: Inv) => r.vat_no || r.eik || "";
  const base = (r: Inv, docType: string, number: string) => ({ docType, number, date: r.date, partyId: pid(r), partyName: r.name, description: r.description, invoiceId: r.id });
  const zero = { c10: 0, c20: 0, c11: 0, c21: 0, c12: 0, c22: 0, c13: 0, c24: 0, c14: 0, c15: 0, c16: 0, c19: 0, c23: 0 };

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const sales: SaleRow[] = [];
  for (const r of rows.filter((r) => r.kind === "out")) {
    const s: SaleRow = { seq: 0, ...base(r, CODE[r.doc_type], r.number), ...zero };
    for (const l of linesOf(r)) {
      if (l.vat_rate === 20) { s.c11 += l.net; s.c21 += l.vat; }
      else if (l.vat_rate === 9) { s.c13 += l.net; s.c24 += l.vat; }
      else if (l.vat_reason === "vod") s.c15 += l.net;          // ВОД, чл. 53
      else if (l.vat_reason === "export") s.c14 += l.net;       // износ, чл. 28
      else if (l.vat_reason === "other0") s.c16 += l.net;       // друга доставка с 0%
      else s.c19 += l.net;                                       // освободена / нерегистрирана
    }
    sales.push(s);
  }
  // Протоколи за самоначисляване: влизат и в дневника за продажбите (кл. 12 и 22).
  // При вътрешно обратно начисляване (чл. 163а) доставката е в страната: кл. 11 и 21 (или 13 и 24 при 9%). ЗА ПРОВЕРКА: кодът в 02-27 / 03-45 не се попълва.
  for (const r of rows.filter((r) => r.kind === "in" && r.rc_type)) {
    const s: SaleRow = { seq: 0, ...base(r, "09", r.protocol_no ?? r.number), ...zero };
    for (const l of linesOf(r)) {
      if (r.rc_type !== "163a") { s.c12 += l.net; s.c22 += l.vat; }
      else if (l.vat_rate === 9) { s.c13 += l.net; s.c24 += l.vat; }
      else { s.c11 += l.net; s.c21 += l.vat; }
    }
    sales.push(s);
  }
  // Протоколи по чл. 117 без фактура: лични нужди (основата в кл. 11 или 13, данъкът в кл. 23) и корекция по чл. 79 (кл. 11/21 или 13/24).
  const own = (await pg.query<{ vat_no: string; eik: string; name: string }>("select vat_no, eik, name from settings where id=1")).rows[0];
  const { rows: prot } = await pg.query<{ id: number; kind: string; number: string; date: string; description: string; base: number; vat_rate: number; vat: number }>(
    "select id, kind, number, date::text, description, base, vat_rate, vat from vat_protocols where date between $1 and $2 order by date, id", [first, lastD]);
  for (const p of prot) {
    const s: SaleRow = { seq: 0, docType: "09", number: p.number, date: p.date, partyId: own?.vat_no || own?.eik || "", partyName: own?.name ?? "", description: p.description,
      invoiceId: 1e9 + p.id, link: `/vat/protocols/${p.id}`, ...zero };
    if (p.vat_rate === 9) s.c13 = p.base; else s.c11 = p.base;
    if (p.kind === "personal") s.c23 = p.vat; else if (p.vat_rate === 9) s.c24 = p.vat; else s.c21 = p.vat;
    sales.push(s);
  }
  // Отчети от касов апарат (вид 81): продажбите без фактура за месеца, след сторното и без фактурираното
  const { rows: fis } = await pg.query<{ id: number; device: string; last_block: string; date_to: string; amounts: FiscalAmounts }>(
    "select id, device, last_block, date_to::text, amounts from fiscal_reports where date_to between $1 and $2 order by date_to, id", [first, lastD]);
  for (const f of fis) {
    const t = fiscalTotals(f.amounts);
    sales.push({ seq: 0, docType: "81", number: f.last_block || String(f.id), date: f.date_to, partyId: "", partyName: "Продажби през касов апарат",
      description: `Отчет ФУ ${f.device}`.trim(), invoiceId: 2e9 + f.id, link: `/vat/fiscal/${f.id}`, ...zero, c11: t.base20, c21: t.vat20, c13: t.base9, c24: t.vat9, c19: t.exempt });
  }
  // Анулираните през месеца издадени документи: в дневника с празни суми (номерът е зает) [lgr, nap-specs.md 1.6]
  const { rows: ann } = await pg.query<Inv>(`${SEL} where i.kind='out' and i.annulled_at is not null and i.date between $1 and $2 order by i.date, i.id`, [first, lastD]);
  for (const r of ann) sales.push({ seq: 0, ...base(r, CODE[r.doc_type], r.number), ...zero, description: "АНУЛИРАН", annulled: true });
  for (const s of sales) { s.c10 = s.c11 + s.c12 + s.c13 + s.c14 + s.c15 + s.c16; s.c20 = s.c21 + s.c22 + s.c23 + s.c24; }
  sales.sort((a, b) => a.date.localeCompare(b.date) || a.invoiceId - b.invoiceId).forEach((s, i) => { s.seq = i + 1; });

  const purchases: PurchaseRow[] = rows.filter((r) => r.kind === "in").map((r, i) => {
    // ВОП се записва с фактурата на доставчика; услуга от ЕС с протокола (вид 09); внос с митническата декларация (07).
    const p: PurchaseRow = { seq: i + 1, ...base(r, r.rc_type === "services" ? "09" : CODE[r.doc_type], r.rc_type === "services" ? r.protocol_no ?? r.number : r.number), c30: 0, c31: 0, c41: 0, c32: 0, c42: 0, cash: cashParts.has(r.id) };
    for (const l of linesOf(r)) {
      if (!l.vat) p.c30 += l.net;
      else if (r.partial_credit) { p.c32 += l.net; p.c42 += l.vat; }
      else { p.c31 += l.net; p.c41 += l.vat; }
    }
    return p;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.invoiceId - b.invoiceId).map((p, i) => ({ ...p, seq: i + 1 }));

  const viesMap = new Map<string, ViesRow>();
  for (const s of sales) if (s.c15) {
    const v = viesMap.get(s.partyId) ?? { vin: s.partyId, name: s.partyName, base: 0 };
    v.base += s.c15; viesMap.set(s.partyId, v);
  }

  const sum = <T,>(a: T[], k: keyof T) => a.reduce((t, r) => t + (r[k] as number), 0);
  const d: Record<string, number> = {
    "01-01": sum(sales, "c10"), "01-20": sum(sales, "c20"), "01-11": sum(sales, "c11"), "01-21": sum(sales, "c21"),
    "01-12": sum(sales, "c12"), "01-22": sum(sales, "c22"), "01-23": sum(sales, "c23"), "01-13": sum(sales, "c13"), "01-24": sum(sales, "c24"),
    "01-14": sum(sales, "c14"), "01-15": sum(sales, "c15"), "01-16": sum(sales, "c16"), "01-19": sum(sales, "c19"),
    "01-30": sum(purchases, "c30"), "01-31": sum(purchases, "c31"), "01-41": sum(purchases, "c41"),
    "01-32": sum(purchases, "c32"), "01-42": sum(purchases, "c42"),
  };
  // Годишна корекция по чл. 73, ал. 8 (в декларацията за декември или месеца, в който е приложена)
  const corr = (await pg.query<{ correction: number }>("select correction from vat_coef_year where applied_month=$1 and year=$2", [month, year])).rows[0];
  d["01-43"] = corr?.correction ?? 0;
  d["01-40"] = d["01-41"] + Math.round(d["01-42"] * coef) + d["01-43"];
  const diff = d["01-20"] - d["01-40"];
  d["01-50"] = Math.max(0, diff); d["01-60"] = Math.max(0, -diff);

  const purchaseVatFull = d["01-41"] + d["01-42"];
  const { rows: cl } = await pg.query("select 1 from vat_periods where year=$1 and month=$2", [year, month]);
  const { rows: pd } = await pg.query<{ s: number }>("select coalesce(sum(amount),0)::int s from payments where counter_account='4539' and vat_year=$1 and vat_month=$2", [year, month]);
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return {
    year, month, sales, purchases, vies: [...viesMap.values()], decl: d, payable: d["01-50"], refundable: d["01-60"],
    closed: cl.length > 0, paid: pd[0].s, dueDate: vatDue(year, month), monthEnded: today > lastDay,
    cashRegime, coef, purchaseVatFull,
  };
}

/** Месеци с фактури и тяхното състояние, най-новите първо. */
export async function vatPeriods() {
  const pg = await db();
  const { rows } = await pg.query<{ y: number; m: number; closed: boolean }>(`
    select distinct extract(year from date)::int y, extract(month from date)::int m,
      exists(select 1 from vat_periods v where v.year=extract(year from i.date) and v.month=extract(month from i.date)) closed
    from invoices i order by 1 desc, 2 desc`);
  return rows;
}
