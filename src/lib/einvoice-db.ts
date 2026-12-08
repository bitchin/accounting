import "server-only";
import { fxRateHref, mdLink, openVatMonth } from "./places";
import { isPaymentMethod } from "./invoice-payment";
// Електронни фактури в базата: XML за издадените, кутия за получените, запис на получените като покупки.
import { createHash } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { audit, createInvoice, duplicateNumber, nextDocNumber, vatLocked } from "./db";
import { ensureNapCodes } from "./nap-codes";
import { rateOn } from "./fx";
import { parseUbl, ublXml, type ParsedUbl, type UblParty } from "./ubl";
import { checkUbl, type Issue } from "./einvoice-check";
import { userError } from "./user-error";
import type { DocType, LineIn, RcType } from "./invoice-lines";
import { findOrCreateParty } from "./parties";

type Q = PGlite | Transaction;

const DDL = `
alter table parties add column if not exists email text;
alter table parties add column if not exists address text;
alter table invoices add column if not exists einv_sent_at timestamptz;
alter table invoices add column if not exists einv_sent_to text;
alter table invoices add column if not exists source text;
alter table invoices add column if not exists external_id text;
alter table invoices add column if not exists order_ref text;
alter table invoices add column if not exists buyer_ref text;
create table if not exists einvoice_inbox (
  id serial primary key, received_at timestamptz not null default now(), source text not null, filename text, xml text not null, sha text not null unique,
  format text, doc_type text, number text, doc_date date, seller_name text, seller_vat text, seller_eik text, currency text, total int,
  status text not null default 'new', invoice_id int, note text);
create table if not exists api_keys (
  id serial primary key, name text not null, prefix text not null, hash text not null unique, scope text not null default 'write',
  created_at timestamptz not null default now(), created_by text, last_used_at timestamptz, uses int not null default 0, revoked_at timestamptz);
create table if not exists api_idem (
  key_id int not null, idem text not null, req_hash text not null, status int not null, body jsonb not null,
  created_at timestamptz not null default now(), primary key (key_id, idem));
`;

const ready = new WeakSet<object>();
export async function ensureEinvoice(pg: Q) {
  if (ready.has(pg)) return;
  await ensureNapCodes(pg);
  await pg.exec(DDL);
  ready.add(pg);
}

type Settings = { name: string; eik: string; vat_no: string; vat_registered: boolean; address: string; city: string | null; postcode: string | null; iban: string; bank: string; email: string };
export async function companySettings(pg: Q): Promise<Settings> {
  await ensureEinvoice(pg);
  return (await pg.query<Settings>("select name, eik, vat_no, vat_registered, address, city, postcode, iban, bank, email from settings where id=1")).rows[0];
}
export const myVat = (c: Settings) => (c.vat_registered ? (c.vat_no || (c.eik ? `BG${c.eik}` : "")).replace(/\s/g, "").toUpperCase() : "");

/** Издаден документ като е-фактура (UBL 2.1). Връща XML, резултата от проверката и име на файл. */
export async function buildEinvoice(pg: Q, id: number, opts: { pdf?: Uint8Array | null } = {}): Promise<{ xml: string; issues: Issue[]; filename: string; number: string; email: string | null; party: string }> {
  await ensureEinvoice(pg);
  const i = (await pg.query<{ kind: string; number: string; date: string; due: string; tax_date: string | null; doc_type: DocType; ref_invoice_id: number | null; annulled: boolean;
    party: string; eik: string | null; vat_no: string | null; country: string | null; email: string | null; address: string | null; currency: string; vat: number; payment_method: string; order_ref: string | null; buyer_ref: string | null }>(`
    select i.kind, i.number, i.date::text, i.due::text, to_char(i.tax_date,'YYYY-MM-DD') tax_date, i.doc_type, i.ref_invoice_id, i.annulled_at is not null annulled,
      p.name party, p.eik, p.vat_no, p.country, p.email, p.address, i.currency, i.vat, i.payment_method, i.order_ref, i.buyer_ref
    from invoices i join parties p on p.id=i.party_id where i.id=$1`, [id])).rows[0];
  if (!i) throw userError("Няма такъв документ.");
  if (i.kind !== "out") throw userError("Електронна фактура се създава само за издадени документи.");
  if (i.annulled) throw userError("Документът е анулиран.");
  const c = await companySettings(pg);
  const lines = (await pg.query<{ description: string; unit: string; qty: string; price: number; vat_rate: number; vat_reason: string | null; net: number; vat: number; cur_price: number | null }>(
    "select description, unit, qty::text, price, vat_rate, vat_reason, net, vat, cur_price from invoice_lines where invoice_id=$1 order by pos, id", [id])).rows;
  const ref = i.ref_invoice_id ? (await pg.query<{ number: string; date: string }>("select number, date::text from invoices where id=$1", [i.ref_invoice_id])).rows[0] ?? null : null;
  const foreign = i.currency && i.currency !== "EUR";
  const sign = i.doc_type === "credit" ? -1 : 1;
  const me: UblParty = { name: c.name, eik: c.eik, vatNo: myVat(c) || null, country: "BG", address: c.address, city: c.city, postcode: c.postcode, email: c.email || null };
  const buyer: UblParty = { name: i.party, eik: i.eik, vatNo: i.vat_no, country: i.country || "BG", address: i.address, email: i.email };
  const xml = ublXml({
    number: i.number, date: i.date, due: i.due, taxDate: i.tax_date, docType: i.doc_type, ref,
    seller: me, buyer,
    lines: lines.map((l) => {
      const qty = Number(l.qty);
      if (!foreign || l.cur_price == null) return { ...l, qty };
      const net = sign * Math.round(qty * l.cur_price);
      return { ...l, qty, price: l.cur_price, net, vat: Math.round((net * l.vat_rate) / 100) };
    }),
    iban: c.iban || null, bank: c.bank || null, sellerVatRegistered: c.vat_registered,
    paymentMethod: isPaymentMethod(i.payment_method) ? i.payment_method : "bank",
    currency: foreign ? i.currency : "EUR", vatEur: i.vat,
    buyerReference: i.buyer_ref, orderReference: i.order_ref,
    pdf: opts.pdf ? { base64: Buffer.from(opts.pdf).toString("base64"), filename: `faktura-${i.number}.pdf` } : null,
  });
  return { xml, issues: checkUbl(xml, "е-фактура"), filename: `efaktura-${i.number}.xml`, number: i.number, email: i.email, party: i.party };
}

// ---------- Получени е-фактури ----------

export type InboxRow = { id: number; received_at: string; source: string; filename: string | null; format: string | null; doc_type: string | null; number: string | null; doc_date: string | null;
  seller_name: string | null; seller_vat: string | null; currency: string | null; total: number | null; status: "new" | "imported" | "rejected"; invoice_id: number | null; note: string | null };

/** Записва получен XML в кутията. Ако същият файл вече е получен, връща стария запис. */
export async function inboxAdd(pg: Q, v: { source: string; filename?: string | null; xml: string }): Promise<{ id: number; duplicate: boolean; parsed: ParsedUbl }> {
  await ensureEinvoice(pg);
  const parsed = parseUbl(v.xml);
  const sha = createHash("sha256").update(v.xml).digest("hex");
  const old = (await pg.query<{ id: number }>("select id from einvoice_inbox where sha=$1", [sha])).rows[0];
  if (old) return { id: old.id, duplicate: true, parsed };
  const id = (await pg.query<{ id: number }>(`insert into einvoice_inbox (source, filename, xml, sha, format, doc_type, number, doc_date, seller_name, seller_vat, seller_eik, currency, total)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [v.source, v.filename ?? null, v.xml, sha, parsed.format, parsed.docType, parsed.number || null, /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null,
      parsed.seller.name, parsed.seller.vatNo, parsed.seller.eik, parsed.currency, parsed.total])).rows[0].id;
  return { id, duplicate: false, parsed };
}

export async function inboxList(pg: Q, status?: string): Promise<InboxRow[]> {
  await ensureEinvoice(pg);
  return (await pg.query<InboxRow>(`select id, to_char(received_at, 'YYYY-MM-DD HH24:MI') received_at, source, filename, format, doc_type, number, to_char(doc_date,'YYYY-MM-DD') doc_date,
    seller_name, seller_vat, currency, total, status, invoice_id, note from einvoice_inbox ${status ? "where status=$1" : ""} order by received_at desc, id desc limit 500`, status ? [status] : [])).rows;
}

export async function inboxGet(pg: Q, id: number) {
  await ensureEinvoice(pg);
  const r = (await pg.query<InboxRow & { xml: string }>(`select id, to_char(received_at, 'YYYY-MM-DD HH24:MI') received_at, source, filename, xml, format, doc_type, number, to_char(doc_date,'YYYY-MM-DD') doc_date,
    seller_name, seller_vat, currency, total, status, invoice_id, note from einvoice_inbox where id=$1`, [id])).rows[0];
  if (!r) return null;
  const parsed = parseUbl(r.xml);
  return { ...r, parsed, review: await reviewIncoming(pg, parsed, r.format === "UBL" ? checkUbl(r.xml, "XML") : []) };
}

export type Review = { issues: Issue[]; partyId: number | null; foreign: boolean; duplicateId: number | null; fxRate: number | null; locked: boolean };

/** Какво ще стане при запис: позната ли е фирмата, дублиран ли е номерът, до нас ли е адресирана, курс. */
export async function reviewIncoming(pg: Q, p: ParsedUbl, base: Issue[] = []): Promise<Review> {
  const issues = [...base];
  const add = (level: Issue["level"], msg: string, field = "") => issues.push({ file: "Проверка", level, msg, field });
  const c = await companySettings(pg);
  const vat = myVat(c), norm = (s?: string | null) => (s ?? "").replace(/\s/g, "").toUpperCase();
  const sellerIsMe = (p.seller.vatNo && norm(p.seller.vatNo) === vat) || (p.seller.eik && p.seller.eik === c.eik);
  if (sellerIsMe) add("error", "Продавачът във файла е вашата фирма. Това е издадена от вас фактура, а не получена. Издадените фактури се въвеждат от „Нова фактура“ или през API.");
  const buyerIsMe = (p.buyer.vatNo && vat && norm(p.buyer.vatNo) === vat) || (p.buyer.eik && p.buyer.eik === c.eik) || (!p.buyer.vatNo && !p.buyer.eik);
  if (!buyerIsMe) add("warn", `Купувачът във файла е „${p.buyer.name}“${p.buyer.vatNo ? `, ${p.buyer.vatNo}` : ""}, а не вашата фирма. Проверете дали фактурата е за вас: без вашите данни не може да ползвате данъчен кредит.`);
  if (!p.number) add("error", "Във файла липсва номер на фактурата.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) add("error", "Във файла липсва дата на фактурата.");
  if (!p.lines.length) add("error", "Във файла няма редове.");
  let partyId: number | null = null;
  if (p.seller.eik) partyId = (await pg.query<{ id: number }>("select id from parties where eik=$1 order by id limit 1", [p.seller.eik])).rows[0]?.id ?? null;
  if (!partyId && p.seller.vatNo) partyId = (await pg.query<{ id: number }>("select id from parties where upper(replace(vat_no,' ',''))=$1 order by id limit 1", [norm(p.seller.vatNo)])).rows[0]?.id ?? null;
  const foreign = (p.seller.country ?? "BG") !== "BG";
  let duplicateId: number | null = null;
  if (partyId && p.number) duplicateId = (await pg.query<{ id: number }>("select id from invoices where kind='in' and party_id=$1 and ltrim(number,'0')=ltrim($2,'0') limit 1", [partyId, p.number])).rows[0]?.id ?? null;
  if (duplicateId) add("error", `Фактура № ${p.number} от този доставчик вече е въведена.`);
  let fxRate: number | null = 1;
  if (p.currency !== "EUR") {
    if (p.vatEur && p.vat) fxRate = Math.round((p.vat / p.vatEur) * 1e6) / 1e6;
    else fxRate = (await rateOn(pg, p.date, p.currency))?.rate ?? null;
    if (!fxRate) add("error", `Фактурата е в ${p.currency}, а няма курс към ${p.date.split("-").reverse().join(".")}. ${mdLink("Изтеглете или въведете курса", fxRateHref(p.currency, p.date))}.`);
  }
  if (!foreign) {
    const odd = p.lines.filter((l) => ![0, 9, 20].includes(l.vat_rate));
    if (odd.length) add("error", `Ставка ${odd[0].vat_rate}% не съществува в България (само 20%, 9% и 0%).`);
  } else if (p.vat > 0) add("warn", "Доставчикът е начислил ДДС на своята държава. То не се приспада в България; записва се като част от разхода.");
  const locked = /^\d{4}-\d{2}-\d{2}$/.test(p.date) && await vatLocked(pg as Transaction, p.date);
  if (locked) add("warn", "Месецът на фактурата е приключен по ДДС. Тя ще бъде записана, ако изберете дата в отворен месец, или след като отворите месеца.");
  const diff = Math.abs(p.lines.reduce((s, l) => s + l.net, 0) - p.net);
  if (diff > 2) add("warn", "Сборът на редовете не съвпада с общата сума без ДДС във файла (вероятно има обща отстъпка). Проверете сумите след записа.");
  return { issues, partyId, foreign, duplicateId, fxRate, locked };
}

/** Записва получена е-фактура като покупка. Връща номера на новата фактура в програмата. */
export async function importParsed(t: Transaction, p: ParsedUbl, o: { category: string; rc: "auto" | "vop" | "services" | "none"; date?: string; source: string; inboxId?: number | null }): Promise<number> {
  await ensureEinvoice(t);
  const r = await reviewIncoming(t, p);
  const date = o.date && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : p.date;
  const blocking = r.issues.filter((i) => i.level === "error" && i.file === "Проверка");
  if (blocking.length) throw userError(blocking[0].msg);
  if (await vatLocked(t, date)) throw userError(`Месецът е приключен по ДДС. Изберете дата в отворен месец или ${openVatMonth(date)}.`);
  const s = p.seller;
  let partyId = r.partyId;
  if (!partyId) partyId = await findOrCreateParty(t, { name: s.name, eik: s.eik, vat: s.vatNo, country: s.country === "BG" ? "BG" : s.country || "EU", email: s.email ?? null, address: [s.address, s.postcode, s.city].filter(Boolean).join(", ") || null });
  if (await duplicateNumber(t, "in", p.number, partyId)) throw userError(`Фактура № ${p.number} от ${s.name} вече е въведена.`);
  const eu = r.foreign && ["AT", "BE", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "EL", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"].includes((s.country ?? "").toUpperCase());
  const rcAuto = p.lines.some((l) => l.vat_cat === "AE") ? "services" : p.lines.some((l) => l.vat_cat === "K") ? "vop" : "services";
  const rcType: RcType | null = !eu || p.vat > 0 || o.rc === "none" ? null : o.rc === "auto" ? rcAuto : o.rc;
  // чуждестранното ДДС влиза в разхода
  const gross = r.foreign && p.vat > 0;
  const lines: LineIn[] = p.lines.map((l) => {
    const price = gross ? Math.round(l.price * (1 + l.vat_rate / 100)) : l.price;
    const rate = rcType ? (l.vat_rate === 9 ? 9 : 20) : gross ? 0 : l.vat_rate;
    return { description: l.description.slice(0, 300), unit: l.unit, qty: l.qty, price: Math.max(1, Math.round(price)), vat_rate: rate,
      vat_reason: rate === 0 ? (l.vat_cat === "E" ? "exempt" : "other0") : null, category: o.category };
  });
  const id = await createInvoice(t, {
    kind: "in", number: p.number, partyId, date, due: p.due || date, lines, docType: p.docType,
    rcType, protocolNo: rcType ? await nextDocNumber(t) : null,
    currency: p.currency, fxRate: r.fxRate ?? 1, taxDate: p.taxDate && p.taxDate !== date ? p.taxDate : null,
  });
  await t.query("update invoices set source=$2 where id=$1", [id, o.source]);
  if (o.inboxId) await t.query("update einvoice_inbox set status='imported', invoice_id=$2 where id=$1", [o.inboxId, id]);
  await audit(t, "create", "invoice", id, { number: p.number, date, kind: "in", from: "е-фактура", source: o.source });
  return id;
}
