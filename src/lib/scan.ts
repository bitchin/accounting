import "server-only";
// Разчитане на фактура (снимка или PDF, вкл. една страница от многостраничен PDF): общо за формата и за опростения екран.
import { saveAttachment } from "./attachments";
import { db } from "./db";
import { logError } from "./errlog";
import type { Part } from "./ocr";
import type { Prefill } from "@/app/invoices/new/InvoiceForm";

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export type ScanResult =
  | { ok: true; kind: "out" | "in"; prefill: Prefill; total: number; currency: string; warnings: string[]; scanFile?: number; continuation: boolean }
  | { ok: false; code: string; message: string };

/** Разчита един файл (снимка или PDF) и подготвя данните за записа. Правата се проверяват от извикващия. */
export async function scanUpload(f: FormDataEntryValue | null, by: string, part?: Part): Promise<ScanResult> {
  if (!(f instanceof File) || !f.size) return { ok: false, code: "nofile", message: "Изберете снимка или PDF." };
  const okTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
  if (!okTypes.includes(f.type)) return { ok: false, code: "type", message: "Поддържам снимки (JPG, PNG) и PDF." };
  let ocr: typeof import("./ocr");
  try { ocr = await import("./ocr"); }
  catch (e) { logError("ocr:import", e); return { ok: false, code: "failed", message: "Липсва пакет за разпознаване. Спрете програмата и пуснете „npm install“." }; }
  let r;
  const bytes = Buffer.from(await f.arrayBuffer());
  try { r = await ocr.readInvoice(bytes, f.type, await (await import("./queries")).getCompany(), part); }
  catch (e) {
    if (e instanceof ocr.OcrError) { if (e.code === "failed") logError("ocr", e); return { ok: false, code: e.code, message: e.message }; }
    logError("ocr", e);
    return { ok: false, code: "failed", message: "Нещо се обърка. Опитайте пак." };
  }
  const warnings: string[] = [];
  const kind = r.direction === "sale" ? "out" : "in";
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
  const { rows: found } = await pg.query<{ id: number }>(
    "select id from parties where ($1<>'' and eik=$1) or ($2<>'' and upper(vat_no)=$2) or lower(name)=lower($3) order by id limit 1", [eik, vatNo, r.counterparty_name.trim()]);
  const partyId = found[0] ? String(found[0].id) : "";
  if (partyId && r.number) {
    const { rows } = await pg.query("select 1 from invoices where party_id=$1 and number=$2", [Number(partyId), r.number]);
    if (rows.length) warnings.unshift("Внимание: фактура с този номер от тази фирма вече е въведена.");
  }
  const cats = kind === "in" ? ["materials", "fuel", "rent", "utilities", "services", "other"] : ["products", "services", "goods", "other"];
  // снимката се пази като прикачен файл (entity_id 0 = още без фактура) и се връзва при записа
  let scanFile: number | undefined;
  try { scanFile = await saveAttachment(pg, "invoice", 0, { name: f.name || "faktura.jpg", type: f.type, bytes }, by); } catch (e) { logError("scan:attach", e); }
  return {
    ok: true, kind, warnings, continuation: !!r.continuation, total: Math.round(r.total * 100), currency, scanFile,
    prefill: {
      partyId, partyName: r.counterparty_name, eik, foreign: !!r.counterparty_country && r.counterparty_country.toUpperCase() !== "BG",
      number: r.number, description: r.description, category: cats.includes(r.category) ? r.category : kind === "in" ? "other" : "products",
      price: (Math.round(r.net * 100) / 100).toFixed(2), date: isDate(r.date) ? r.date : "", due: isDate(r.due) ? r.due : isDate(r.date) ? r.date : "",
      rate: String(rate),
      ...(currency !== "EUR" ? { currency, fxRate: currency === "BGN" ? String(BGN_RATE).replace(".", ",") : "" } : {}),
    },
  };
}

