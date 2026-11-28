import "server-only";
// API за фактури: създаване от JSON или от е-фактура (UBL/CII), четене, анулиране.
import { z } from "zod";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { audit, createInvoice, duplicateNumber, nextDocNumber, unpost, vatLocked } from "./db";
import { ensureEinvoice, importParsed, inboxAdd, myVat, companySettings } from "./einvoice-db";
import { invoiceBlockers } from "./invoice-blockers";
import { rateOn } from "./fx";
import { addDaysIso, todayIso } from "./format";
import { EXPENSE_CATS, INCOME_CATS } from "./accounts";
import { checkEik, checkVatNo } from "./validate";
import type { ParsedUbl } from "./ubl";
import type { LineIn, VatReason } from "./invoice-lines";

type Q = PGlite | Transaction;

/** Грешка с HTTP код и поле, което да се покаже на външната система. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public field?: string) { super(message); }
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Датата трябва да е ГГГГ-ММ-ДД.");
const REASONS = ["vod", "export", "other0", "exempt", "nonreg"] as const;
export const LineSchema = z.object({
  description: z.string().trim().min(1, "Липсва описание на реда.").max(300),
  qty: z.number().positive("Количеството трябва да е положително.").max(1e9).default(1),
  unit: z.string().trim().max(20).default("бр."),
  price: z.number().positive("Цената трябва да е положителна (без ДДС, в единици валута, напр. 12.50).").max(1e10),
  vat_rate: z.union([z.literal(20), z.literal(9), z.literal(0)], { error: "Ставката на ДДС е 20, 9 или 0." }).default(20),
  vat_reason: z.enum(REASONS).optional(),
  category: z.string().trim().max(40).optional(),
});
export const PartySchema = z.object({
  name: z.string().trim().min(1, "Липсва име на фирмата или лицето.").max(200),
  eik: z.string().trim().max(13).optional(),
  vat_no: z.string().trim().max(15).optional(),
  country: z.string().trim().regex(/^[A-Z]{2}$/, "Държавата е код от 2 главни букви, напр. BG, DE.").default("BG"),
  email: z.string().trim().email("Невалиден имейл.").optional(),
  address: z.string().trim().max(300).optional(),
});
export const InvoiceSchema = z.object({
  kind: z.enum(["out", "in"]).default("out"),
  type: z.enum(["invoice", "credit", "debit"]).default("invoice"),
  number: z.string().trim().max(40).optional(),
  date: date.optional(),
  due: date.optional(),
  due_days: z.number().int().min(0).max(365).optional(),
  tax_date: date.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("EUR"),
  fx_rate: z.number().positive().optional(),
  external_id: z.string().trim().min(1).max(100).optional(),
  order_ref: z.string().trim().max(100).optional(),
  buyer_ref: z.string().trim().max(100).optional(),
  ref_invoice_id: z.number().int().positive().optional(),
  ref_number: z.string().trim().max(40).optional(),
  party_id: z.number().int().positive().optional(),
  party: PartySchema.optional(),
  category: z.string().trim().max(40).optional(),
  reverse_charge: z.enum(["vop", "services"]).optional(),
  lines: z.array(LineSchema).min(1, "Добавете поне един ред.").max(500),
}).strict();
export type InvoiceInput = z.infer<typeof InvoiceSchema>;

export function parseInput(body: unknown): InvoiceInput {
  const r = InvoiceSchema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0] as z.core.$ZodIssue & { keys?: string[]; expected?: string; values?: unknown[] };
    const path = i.path.join(".");
    const TYPES: Record<string, string> = { number: "число", string: "текст", array: "списък", object: "обект", boolean: "true или false" };
    const msg = i.code === "unrecognized_keys" ? `Непознато поле: ${(i.keys ?? []).join(", ")}.`
      : i.code === "invalid_type" ? `Полето ${path} липсва или не е ${TYPES[i.expected ?? ""] ?? i.expected}.`
      : i.code === "invalid_union" ? `${path}: ${i.message}`
      : i.code === "invalid_value" ? `Недопустима стойност на ${path}${i.values ? `. Възможни: ${i.values.join(", ")}` : ""}.`
      : i.message;
    throw new ApiError(422, "validation", msg, path || undefined);
  }
  return r.data;
}

const norm = (s?: string | null) => (s ?? "").replace(/\s/g, "").toUpperCase();

/** Намира или създава контрагента по ЕИК / ДДС номер / име. */
async function findParty(t: Transaction, v: InvoiceInput): Promise<number> {
  if (v.party_id) {
    if (!(await t.query("select 1 from parties where id=$1", [v.party_id])).rows.length) throw new ApiError(422, "party_not_found", `Няма контрагент с номер ${v.party_id}.`, "party_id");
    return v.party_id;
  }
  const p = v.party;
  if (!p) throw new ApiError(422, "validation", "Посочете party (име, ЕИК, ДДС номер) или party_id.", "party");
  if (p.country === "BG" && p.eik) { const e = checkEik(p.eik); if (e) throw new ApiError(422, "validation", e, "party.eik"); }
  if (p.vat_no) { const e = checkVatNo(p.vat_no, p.country === "BG" ? p.eik : undefined); if (e) throw new ApiError(422, "validation", e, "party.vat_no"); }
  let id: number | undefined;
  if (p.eik) id = (await t.query<{ id: number }>("select id from parties where eik=$1 order by id limit 1", [p.eik])).rows[0]?.id;
  if (!id && p.vat_no) id = (await t.query<{ id: number }>("select id from parties where upper(replace(vat_no,' ',''))=$1 order by id limit 1", [norm(p.vat_no)])).rows[0]?.id;
  if (!id && !p.eik && !p.vat_no) id = (await t.query<{ id: number }>("select id from parties where lower(name)=lower($1) and coalesce(eik,'')='' and coalesce(vat_no,'')='' order by id limit 1", [p.name])).rows[0]?.id;
  if (id) {
    if (p.email) await t.query("update parties set email=$2 where id=$1 and coalesce(email,'')=''", [id, p.email]);
    if (p.address) await t.query("update parties set address=$2 where id=$1 and coalesce(address,'')=''", [id, p.address]);
    return id;
  }
  return (await t.query<{ id: number }>("insert into parties (name, eik, vat_no, country, email, address) values ($1,$2,$3,$4,$5,$6) returning id",
    [p.name, p.eik || null, p.vat_no ? norm(p.vat_no) : null, p.country, p.email ?? null, p.address ?? null])).rows[0].id;
}

/** Създава фактура от JSON. Връща номера ѝ в програмата. */
export async function createFromInput(t: Transaction, v: InvoiceInput, source: string): Promise<{ id: number; existing: boolean }> {
  await ensureEinvoice(t);
  if (v.external_id) {
    const old = (await t.query<{ id: number }>("select id from invoices where external_id=$1 limit 1", [v.external_id])).rows[0];
    if (old) return { id: old.id, existing: true };
  }
  const kind = v.kind;
  const docDate = v.date ?? todayIso();
  if (await vatLocked(t, docDate)) throw new ApiError(409, "period_closed", `Месецът на датата ${docDate} е приключен по ДДС. Изпратете документа с дата в отворен месец.`, "date");
  const partyId = await findParty(t, v);
  const country = (await t.query<{ country: string }>("select country from parties where id=$1", [partyId])).rows[0]?.country ?? "BG";
  const s = await companySettings(t);
  const cats = kind === "out" ? INCOME_CATS : EXPENSE_CATS;
  const defCat = v.category && cats.some((c) => c.key === v.category) ? v.category : kind === "out" ? "products" : "other";
  const rcType = kind === "in" && country !== "BG" ? v.reverse_charge ?? null : null;
  const lines: LineIn[] = v.lines.map((l, i) => {
    if (l.category && !cats.some((c) => c.key === l.category)) throw new ApiError(422, "validation", `Непознат вид „${l.category}“. Възможни: ${cats.map((c) => c.key).join(", ")}.`, `lines.${i}.category`);
    let rate: number = l.vat_rate, reason: VatReason | null = rate === 0 ? (l.vat_reason ?? (kind === "out" && country !== "BG" ? "vod" : "other0")) : null;
    if (kind === "out" && !s.vat_registered) { rate = 0; reason = "nonreg"; }
    if (rcType) { rate = l.vat_rate === 9 ? 9 : 20; reason = null; }
    return { description: l.description, unit: l.unit, qty: l.qty, price: Math.round(l.price * 100), vat_rate: rate, vat_reason: reason, category: l.category ?? defCat };
  });
  if (lines.some((l) => l.price <= 0)) throw new ApiError(422, "validation", "Цената на всеки ред трябва да е поне 0.01.", "lines");
  let refInvoiceId: number | null = null;
  if (v.type !== "invoice") {
    const ref = v.ref_invoice_id
      ? (await t.query<{ id: number; kind: string; annulled: boolean }>("select id, kind, annulled_at is not null annulled from invoices where id=$1", [v.ref_invoice_id])).rows[0]
      : v.ref_number ? (await t.query<{ id: number; kind: string; annulled: boolean }>("select id, kind, annulled_at is not null annulled from invoices where kind=$1 and ltrim(number,'0')=ltrim($2,'0') and (kind='out' or party_id=$3) and doc_type='invoice' order by id desc limit 1", [kind, v.ref_number, partyId])).rows[0] : undefined;
    if (!ref) throw new ApiError(422, "ref_required", "Кредитното или дебитното известие трябва да сочи фактурата: ref_invoice_id или ref_number.", "ref_invoice_id");
    if (ref.kind !== kind) throw new ApiError(422, "validation", "Известието и фактурата трябва да са от един вид (издадени или получени).", "ref_invoice_id");
    if (ref.annulled) throw new ApiError(422, "validation", "Фактурата е анулирана. Към нея не може да се издава известие.", "ref_invoice_id");
    refInvoiceId = ref.id;
  }
  let number = v.number ?? "";
  if (kind === "out" && !number) number = await nextDocNumber(t);
  if (!number) throw new ApiError(422, "validation", "За получени фактури номерът е задължителен.", "number");
  if (kind === "out") {
    if (!/^\d{1,10}$/.test(number)) throw new ApiError(422, "validation", "Номерът на издадения документ трябва да е до 10 цифри. Пропуснете го, за да се вземе следващият свободен.", "number");
    number = number.padStart(10, "0");
  }
  if (await duplicateNumber(t, kind, number, partyId)) throw new ApiError(409, "duplicate_number", kind === "out" ? `Вече има издаден документ с номер ${number}.` : `От този доставчик вече има фактура с номер ${number}.`, "number");
  let fxRate = 1;
  if (v.currency !== "EUR") {
    fxRate = v.fx_rate ?? (await rateOn(t, docDate, v.currency))?.rate ?? 0;
    if (!fxRate) throw new ApiError(422, "fx_rate_missing", `Няма курс за ${v.currency} към ${docDate}. Подайте fx_rate (единици ${v.currency} за 1 EUR).`, "fx_rate");
  }
  const due = v.due ?? (v.due_days != null ? addDaysIso(docDate, v.due_days) : docDate);
  if (due < docDate) throw new ApiError(422, "validation", "Падежът е преди датата на документа.", "due");
  const id = await createInvoice(t, {
    kind, number, partyId, date: docDate, due, lines, docType: v.type, refInvoiceId, rcType, protocolNo: rcType ? await nextDocNumber(t) : null,
    currency: v.currency, fxRate, taxDate: v.tax_date && v.tax_date !== docDate ? v.tax_date : null,
  });
  await t.query("update invoices set source=$2, external_id=$3, order_ref=$4, buyer_ref=$5 where id=$1", [id, source, v.external_id ?? null, v.order_ref ?? null, v.buyer_ref ?? null]);
  await audit(t, "create", "invoice", id, { number, date: docDate, kind, source });
  return { id, existing: false };
}

const CAT_REASON: Record<string, VatReason> = { K: "vod", G: "export", E: "exempt", O: "nonreg", Z: "other0", AE: "other0" };

/** Издадена от нас фактура като е-фактура: превръща разчетения файл в JSON вход. */
export function inputFromOwnEinvoice(p: ParsedUbl): InvoiceInput {
  return parseInput({
    kind: "out", type: p.docType, number: /^\d{1,10}$/.test(p.number) ? p.number : undefined, date: p.date, due: p.due >= p.date ? p.due : p.date,
    tax_date: p.taxDate ?? undefined, currency: p.currency, ref_number: p.ref ?? undefined,
    party: {
      name: p.buyer.name, eik: p.buyer.eik ?? undefined, vat_no: p.buyer.vatNo ?? undefined, country: (p.buyer.country || "BG").replace("EL", "GR"),
      email: p.buyer.email ?? undefined, address: [p.buyer.address, p.buyer.postcode, p.buyer.city].filter(Boolean).join(", ") || undefined,
    },
    lines: p.lines.map((l) => ({
      description: l.description, qty: l.qty, unit: l.unit, price: l.price / 100,
      vat_rate: [20, 9].includes(l.vat_rate) && l.vat_cat === "S" ? l.vat_rate : 0, vat_reason: l.vat_cat === "S" ? undefined : CAT_REASON[l.vat_cat] ?? "other0",
    })),
  });
}

/** Е-фактура през API: наша (продавачът сме ние) → издадена фактура; чужда → получени, а при autoImport веднага покупка. */
export async function receiveEinvoice(pg: PGlite, xml: string, filename: string | null, source: string, autoImport: boolean, category?: string) {
  const { parseUbl } = await import("./ubl");
  const p = parseUbl(xml);
  const s = await companySettings(pg);
  const vat = myVat(s);
  const mine = (p.seller.vatNo && vat && norm(p.seller.vatNo) === vat) || (!!p.seller.eik && p.seller.eik === s.eik);
  if (mine) {
    const input = inputFromOwnEinvoice(p);
    const r = await pg.transaction((t) => createFromInput(t, input, source));
    return { kind: "out" as const, invoiceId: r.id, existing: r.existing };
  }
  const a = await inboxAdd(pg, { source, filename, xml });
  if (!autoImport) return { kind: "inbox" as const, inboxId: a.id, duplicate: a.duplicate };
  const row = (await pg.query<{ status: string; invoice_id: number | null }>("select status, invoice_id from einvoice_inbox where id=$1", [a.id])).rows[0];
  if (row.status === "imported" && row.invoice_id) return { kind: "in" as const, inboxId: a.id, invoiceId: row.invoice_id, existing: true };
  try {
    const id = await pg.transaction((t) => importParsed(t, p, { category: category && EXPENSE_CATS.some((c) => c.key === category) ? category : "other", rc: "auto", source, inboxId: a.id }));
    return { kind: "in" as const, inboxId: a.id, invoiceId: id, existing: false };
  } catch (e) {
    throw new ApiError(422, "import_failed", `Файлът е приет в „Получени е-фактури“ (№ ${a.id}), но не е записан като покупка: ${(e as Error).message}`);
  }
}

const dec = (c: number | null) => (c == null ? null : Math.round(c) / 100);

/** Фактурата като JSON за API. */
export async function invoiceJson(pg: Q, id: number) {
  await ensureEinvoice(pg);
  const i = (await pg.query<{ id: number; kind: string; doc_type: string; number: string; date: string; due: string; tax_date: string | null; currency: string; fx_rate: number; cur_total: number | null;
    net: number; vat: number; rc_vat: number; annulled_at: string | null; annul_reason: string | null; external_id: string | null; order_ref: string | null; buyer_ref: string | null; source: string | null;
    einv_sent_at: string | null; einv_sent_to: string | null; ref_invoice_id: number | null; created_at: string;
    party_id: number; party: string; eik: string | null; vat_no: string | null; country: string; email: string | null; paid: number }>(`
    select i.id, i.kind, i.doc_type, i.number, i.date::text, i.due::text, to_char(i.tax_date,'YYYY-MM-DD') tax_date, i.currency, i.fx_rate::float fx_rate, i.cur_total,
      i.net, i.vat, i.rc_vat, i.annulled_at::text, i.annul_reason, i.external_id, i.order_ref, i.buyer_ref, i.source, i.einv_sent_at::text, i.einv_sent_to, i.ref_invoice_id, i.created_at::text,
      p.id party_id, p.name party, p.eik, p.vat_no, p.country, p.email,
      (coalesce((select sum(amount) from payments where invoice_id=i.id),0) + coalesce((select sum(o.amount) from offsets o where o.out_invoice_id=i.id or o.in_invoice_id=i.id),0))::int paid
    from invoices i join parties p on p.id=i.party_id where i.id=$1`, [id])).rows[0];
  if (!i) return null;
  const lines = (await pg.query<{ pos: number; description: string; unit: string; qty: string; price: number; vat_rate: number; vat_reason: string | null; category: string; net: number; vat: number; cur_price: number | null }>(
    "select pos, description, unit, qty::text, price, vat_rate, vat_reason, category, net, vat, cur_price from invoice_lines where invoice_id=$1 order by pos, id", [id])).rows;
  const total = i.net + i.vat;
  const status = i.annulled_at ? "annulled" : i.doc_type !== "invoice" ? "issued" : i.paid >= total ? "paid" : i.due < todayIso() ? "overdue" : "open";
  return {
    id: i.id, kind: i.kind, type: i.doc_type, number: i.number, date: i.date, due: i.due, tax_date: i.tax_date, status,
    currency: i.currency, fx_rate: i.fx_rate, total_in_currency: i.currency !== "EUR" ? dec(i.cur_total) : null,
    party: { id: i.party_id, name: i.party, eik: i.eik, vat_no: i.vat_no, country: i.country, email: i.email },
    lines: lines.map((l) => ({ description: l.description, qty: Number(l.qty), unit: l.unit, price: dec(l.cur_price ?? l.price), price_eur: dec(l.price), vat_rate: l.vat_rate, vat_reason: l.vat_reason, category: l.category, net_eur: dec(l.net), vat_eur: dec(l.vat) })),
    totals_eur: { net: dec(i.net), vat: dec(i.vat), reverse_charge_vat: dec(i.rc_vat), total: dec(total), paid: dec(i.paid), due: dec(Math.max(0, total - i.paid)) },
    ref_invoice_id: i.ref_invoice_id, external_id: i.external_id, order_ref: i.order_ref, buyer_ref: i.buyer_ref, source: i.source,
    einvoice_sent: i.einv_sent_at ? { at: i.einv_sent_at, to: i.einv_sent_to } : null,
    annulled: i.annulled_at ? { at: i.annulled_at, reason: i.annul_reason } : null,
    created_at: i.created_at,
    links: { self: `/api/v1/invoices/${i.id}`, ubl: i.kind === "out" ? `/api/v1/invoices/${i.id}/ubl` : null, web: `/invoices/${i.id}` },
  };
}

export async function listJson(pg: Q, q: URLSearchParams) {
  await ensureEinvoice(pg);
  const where: string[] = [], args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
  const kind = q.get("kind");
  if (kind === "out" || kind === "in") add("i.kind=?", kind);
  if (q.get("from") && /^\d{4}-\d{2}-\d{2}$/.test(q.get("from")!)) add("i.date>=?", q.get("from"));
  if (q.get("to") && /^\d{4}-\d{2}-\d{2}$/.test(q.get("to")!)) add("i.date<=?", q.get("to"));
  if (q.get("number")) add("ltrim(i.number,'0')=ltrim(?,'0')", q.get("number"));
  if (q.get("external_id")) add("i.external_id=?", q.get("external_id"));
  if (q.get("updated_since")) add("i.created_at>=?::timestamptz", q.get("updated_since"));
  const limit = Math.min(Math.max(Number(q.get("limit")) || 50, 1), 200), offset = Math.max(Number(q.get("offset")) || 0, 0);
  const ids = (await pg.query<{ id: number }>(`select i.id from invoices i ${where.length ? "where " + where.join(" and ") : ""} order by i.date desc, i.id desc limit ${limit + 1} offset ${offset}`, args)).rows;
  const data = [];
  for (const r of ids.slice(0, limit)) data.push(await invoiceJson(pg, r.id));
  return { data, has_more: ids.length > limit, next_offset: ids.length > limit ? offset + limit : null };
}

/** Анулира издаден документ (номерът остава зает). */
export async function annulViaApi(t: Transaction, id: number, reason: string, source: string) {
  const r = (await t.query<{ date: string; kind: string; number: string; annulled: boolean }>("select date::text, kind, number, annulled_at is not null annulled from invoices where id=$1", [id])).rows[0];
  if (!r) throw new ApiError(404, "not_found", "Няма такъв документ.");
  if (r.annulled) return;
  if (r.kind !== "out") throw new ApiError(422, "not_issued", "Анулират се само издадени документи.");
  if (await vatLocked(t, r.date)) throw new ApiError(409, "period_closed", "Месецът е приключен по ДДС. Вместо анулиране издайте кредитно известие (type: credit).");
  const b = await invoiceBlockers(t, id);
  if (b) throw new ApiError(409, "blocked", b);
  await unpost(t, "invoice", id);
  await t.query("update invoices set annulled_at=now(), annul_reason=$2 where id=$1", [id, reason]);
  await audit(t, "annul", "invoice", id, { number: r.number, date: r.date, reason, source });
}
