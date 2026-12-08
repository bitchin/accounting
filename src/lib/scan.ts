import "server-only";
// Разчитане на фактура (снимка или PDF, вкл. една страница от многостраничен PDF): общо за формата и за опростения екран.
import { saveAttachment } from "./attachments";
import { db } from "./db";
import { logError } from "./errlog";
import type { Extra, Part, ScannedFiscal } from "./ocr";
import { FISCAL_GROUPS, fiscalProblems, zeroGroups } from "./fiscal";
import { invoicedWithReceipt, type FiscalInput } from "./fiscal-db";
import type { Prefill } from "@/app/invoices/new/InvoiceForm";

/** Отпечатъци на файла: по един за всяка страница на PDF, за снимка един за целия файл. */
export async function fingerprints(bytes: Uint8Array, mime: string): Promise<string[]> {
  const { pdfPageFingerprints, sha } = await import("./pdf-fp");
  if (mime === "application/pdf") { const l = await pdfPageFingerprints(bytes); if (l.length) return l; }
  return [await sha(bytes)];
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Разчетен отчет от касов апарат (вместо фактура). */
export type FiscalScan = { ok: true; fiscal: FiscalInput; warnings: string[]; scanFile?: number };
export type ScanResult =
  | { ok: true; kind: "out" | "in"; prefill: Prefill; total: number; currency: string; warnings: string[]; scanFile?: number; continuation: boolean;
      /** Кредитно или дебитно известие и фактурата, към която е (ако е намерена). */
      docType?: "invoice" | "credit" | "debit"; refNumber?: string; refInvoiceId?: number;
      /** Вече въведен документ със същия номер от същата фирма. */
      existingId?: number }
  | { ok: false; code: string; message: string; scanFile?: number };

/** Разчита един файл (снимка или PDF) и подготвя данните за записа. Правата се проверяват от извикващия. */
export async function scanUpload(f: FormDataEntryValue | null, by: string, part?: Part, extras: Extra[] = [], main?: Extra): Promise<ScanResult | FiscalScan> {
  if (!(f instanceof File) || !f.size) return { ok: false, code: "nofile", message: "Изберете снимка или PDF." };
  const okTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
  if (!okTypes.includes(f.type)) return { ok: false, code: "type", message: "Поддържам снимки (JPG, PNG) и PDF." };
  let ocr: typeof import("./ocr");
  try { ocr = await import("./ocr"); }
  catch (e) { logError("ocr:import", e); return { ok: false, code: "failed", message: "Липсва пакет за разпознаване. Спрете програмата и пуснете „npm install“." }; }
  let r;
  const bytes = Buffer.from(await f.arrayBuffer());
  // файлът се пази веднага (entity_id 0 = още незаписан): и при неуспешно разчитане не се губи, а стои в „Незаписани документи“
  let scanFile: number | undefined;
  try {
    const pgA = await db();
    scanFile = await saveAttachment(pgA, "invoice", 0, { name: f.name || "dokument.pdf", type: f.type, bytes }, by);
    // отпечатъците на страниците: по тях същата страница се познава при повторно качване
    await pgA.query("update attachments set fp=$2 where id=$1", [scanFile, await fingerprints(bytes, f.type)]);
  } catch (e) { logError("scan:attach", e); }
  // сканирана страница: моделът чете картината ѝ (в пълен размер), а към документа остава оригиналният файл
  try { r = await ocr.readInvoice(main?.bytes ?? bytes, main?.mime ?? f.type, await (await import("./queries")).getCompany(), part, extras); }
  catch (e) {
    const at = `${f.name}${part && part.pages > 1 ? `, стр. ${part.page} от ${part.pages}` : ""}`;
    if (e instanceof ocr.OcrError) { if (e.code === "failed") logError(`ocr: ${at}`, e.cause ?? e, { message: e.message }); return { ok: false, code: e.code, message: e.message, scanFile }; }
    logError(`ocr: ${at}`, e);
    return { ok: false, code: "failed", message: "Нещо се обърка. Опитайте пак.", scanFile };
  }
  // известията понякога са с минус: сумите се пазят положителни, а видът казва, че намаляват
  r = { ...r, net: Math.abs(r.net), vat: Math.abs(r.vat), total: Math.abs(r.total) };
  if (r.doc_kind === "fiscal_report") return fiscalScan(r.fiscal, r.notes, scanFile);
  const warnings: string[] = [];
  let kind: "out" | "in" = r.direction === "sale" ? "out" : "in";
  // основната валута е еврото; всяка друга (вкл. лев по фиксирания курс) се води като чужда валута по курса към датата
  const { BGN_RATE } = await import("./fx");
  let currency = (r.currency || "EUR").trim().toUpperCase();
  if (["ЛВ", "ЛВ.", "LV", "LEV", "LEVA"].includes(currency)) currency = "BGN";
  if (["€", "EURO", "ЕВРО"].includes(currency)) currency = "EUR";
  if (!/^[A-Z]{3}$/.test(currency)) { warnings.push("Не разчетох валутата на фактурата. Приех евро, проверете."); currency = "EUR"; }
  if (currency === "BGN") warnings.push(`Фактурата е в лева. Записва се като валутна по фиксирания курс ${String(BGN_RATE).replace(".", ",")} лв. за 1 €.`);
  else if (currency !== "EUR") warnings.push(`Фактурата е в ${currency}. Сумите се превръщат в евро по курса на ЕЦБ към датата на фактурата; проверете курса.`);
  let rate = [20, 9, 0].includes(r.vat_rate) ? r.vat_rate : 20;
  if (!r.vat && r.net) rate = 0;
  if (Math.abs((r.net * rate) / 100 - r.vat) > 0.05) warnings.push(`ДДС на фактурата е ${r.vat.toFixed(2)}, а по ставката излиза ${((r.net * rate) / 100).toFixed(2)}. Проверете.`);
  // по-стари модели понякога отбелязват еврото като „необичайно“ за българска фактура; това не е вярно от 2026 г.
  const notes = r.notes.split(/(?<=[.!?])\s+/).filter((x) => !/(евро|EUR|€)/i.test(x) || !/необичайн|странн|неочаквано|нетипичн|обикновено.*лев|BGN.*очаква/i.test(x)).join(" ").trim();
  if (notes) warnings.push(notes);

  const pg = await db();
  const eik = r.counterparty_eik.replace(/\D/g, "");
  const vatNo = r.counterparty_vat.replace(/\s/g, "").toUpperCase();
  // вече въведен контрагент: първо по ЕИК и ДДС номер, после по име; от него се попълва нечетливото име
  const { rows: found } = await pg.query<{ id: number; name: string; eik: string | null }>(
    "select id, name, eik from parties where ($1<>'' and eik=$1) or ($2<>'' and upper(vat_no)=$2) or ($3<>'' and lower(name)=lower($3)) order by ($1<>'' and eik=$1) desc, id limit 1", [eik, vatNo, r.counterparty_name.trim()]);
  const partyId = found[0] ? String(found[0].id) : "";
  // Платформи (Glovo и др.) слагат нашата фирма най-отгоре като клиент, а себе си в долния колонтитул, и разчитането
  // понякога ги взима за наша продажба. Ако досега от тази фирма има само получени фактури, а номерът не е от нашата поредица, е покупка.
  if (kind === "out" && partyId) {
    const h = (await pg.query<{ ins: number; outs: number; last: string | null }>(`select
      (select count(*) from invoices where party_id=$1 and kind='in')::int ins, (select count(*) from invoices where party_id=$1 and kind='out')::int outs,
      (select number from invoices where kind='out' and doc_type='invoice' order by date desc, id desc limit 1) last`, [Number(partyId)])).rows[0];
    const ours = !!h.last && h.last.length === r.number.trim().length && h.last.slice(0, 4) === r.number.trim().slice(0, 4);
    if (h.ins > 0 && h.outs === 0 && !ours) {
      kind = "in";
      warnings.push(`Разчетох документа като наша продажба, но от ${found[0].name} досега има само получени фактури и номерът не е от нашата поредица. Записвам го като покупка (разход). Проверете.`);
    }
  }
  // същият документ вече е въведен (същата фирма и номер, без значение от водещите нули)
  let existing: { id: number; number: string } | undefined;
  if (partyId && r.number.trim())
    existing = (await pg.query<{ id: number; number: string }>("select id, number from invoices where party_id=$1 and ltrim(number,'0')=ltrim($2,'0') and annulled_at is null order by id limit 1", [Number(partyId), r.number.trim()])).rows[0];
  if (existing) warnings.unshift("Внимание: документ с този номер от тази фирма вече е въведен.");
  const docType = r.doc_type === "credit" || r.doc_type === "debit" ? r.doc_type : "invoice";
  let refInvoiceId: number | undefined;
  if (docType !== "invoice" && partyId && r.ref_number.trim())
    refInvoiceId = (await pg.query<{ id: number }>("select id from invoices where party_id=$1 and kind=$2 and ltrim(number,'0')=ltrim($3,'0') and doc_type='invoice' limit 1", [Number(partyId), kind, r.ref_number.trim()])).rows[0]?.id;
  if (docType === "credit") warnings.unshift(`Това е кредитно известие${r.ref_number ? ` към фактура № ${r.ref_number}` : ""}: намалява сумата${refInvoiceId ? "" : ". Фактурата не е намерена сред въведените, известието се записва самостоятелно"}.`);
  const cats = kind === "in" ? ["materials", "fuel", "rent", "utilities", "services", "other"] : ["products", "services", "goods", "other"];
  return {
    ok: true, kind, warnings, continuation: !!r.continuation, docType, refNumber: r.ref_number.trim(), refInvoiceId, existingId: existing?.id, total: Math.round(r.total * 100), currency, scanFile,
    prefill: {
      partyId, partyName: r.counterparty_name.trim() || found[0]?.name || "", eik: eik || found[0]?.eik || "", foreign: !!r.counterparty_country && r.counterparty_country.toUpperCase() !== "BG",
      number: r.number, description: r.description, category: cats.includes(r.category) ? r.category : kind === "in" ? "other" : "products",
      price: (Math.round(r.net * 100) / 100).toFixed(2), date: isDate(r.date) ? r.date : "", due: isDate(r.due) ? r.due : isDate(r.date) ? r.date : "",
      rate: String(rate),
      ...(["bank", "cash", "card"].includes(r.payment_method) ? { paymentMethod: r.payment_method } : {}),
      ...(currency !== "EUR" ? { currency, fxRate: currency === "BGN" ? String(BGN_RATE).replace(".", ",") : "" } : {}),
    },
  };
}


async function fiscalScan(x: ScannedFiscal, notes: string, scanFile: number | undefined): Promise<FiscalScan> {
  const c = (n: number) => Math.round((Number(n) || 0) * 100);
  const g = (o: ScannedFiscal["turnover"]) => { const r = zeroGroups(); for (const k of FISCAL_GROUPS) r[k.key] = c(o?.[k.key] ?? 0); return r; };
  const amounts = { turnover: g(x.turnover), vat: g(x.vat), sTurnover: g(x.storno_turnover), sVat: g(x.storno_vat), invoicedBase: 0, invoicedVat: 0, card: c(x.card) };
  amounts.vat.a = 0; amounts.sVat.a = 0;
  const pg = await db();
  // сметката за прихода: както при последния въведен отчет
  let account = "704";
  try { account = (await pg.query<{ account: string }>("select account from fiscal_reports order by id desc limit 1")).rows[0]?.account ?? "704"; } catch { /* още няма таблица */ }
  const fiscal: FiscalInput = { device: x.device.trim().toUpperCase(), fm: x.fm.trim(), dateFrom: isDate(x.date_from) ? x.date_from : "", dateTo: isDate(x.date_to) ? x.date_to : "",
    firstBlock: x.first_block.trim(), lastBlock: x.last_block.trim(), amounts, account, note: "" };
  // Издадените фактури с касов бон са и в оборота на апарата: изваждат се, за да не се отчетат два пъти.
  let invNote = "";
  if (fiscal.dateFrom && fiscal.dateTo) {
    try {
      const inv = await invoicedWithReceipt(pg, fiscal.dateFrom, fiscal.dateTo);
      if (inv.base || inv.vat) {
        amounts.invoicedBase = inv.base; amounts.invoicedVat = inv.vat;
        invNote = `Извадени са продажбите по ${inv.numbers.length} фактури с касов бон (${inv.numbers.join(", ")}): основа ${(inv.base / 100).toFixed(2)} €, ДДС ${(inv.vat / 100).toFixed(2)} €. Те вече са в дневника като фактури. Фактура, платена по банка без касов бон, отбележете в нея „Без касов бон“.`;
      }
    } catch { /* още няма таблица */ }
  }
  const warnings = fiscalProblems(amounts, { from: fiscal.dateFrom, to: fiscal.dateTo });
  if (invNote) warnings.push(invNote);
  if (fiscal.dateFrom && fiscal.dateFrom.slice(8) !== "01") warnings.push(`Периодът започва на ${fiscal.dateFrom.split("-").reverse().join(".")}, а не от 1-во число. Ако началото на отчета е отрязано на снимката, поправете датата; сумите отдолу са за целия период на отчета.`);
  if (notes.trim()) warnings.push(notes.trim());
  return { ok: true, fiscal, warnings, scanFile };
}
