import "server-only";
import { duplicateNumber, nextDocNumber, type InvoiceDoc } from "./db";
import { rateOn } from "./fx";
import { fxRateHref, mdLink } from "./places";
import { linesFromForm, type DocType, type RcType } from "./invoice-lines";
import { isPaymentMethod } from "./invoice-payment";
import { findOrCreateParty } from "./parties";

type Tx = Parameters<typeof nextDocNumber>[0];
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

/** Чете формата за фактура/известие/протокол. Връща документа или текст на грешка. */
export async function readInvoiceForm(t: Tx, fd: FormData, existing?: { id: number; kind: "out" | "in"; number: string; doc_type: DocType; ref_invoice_id: number | null; protocol_no: string | null }): Promise<{ doc?: InvoiceDoc; err?: string }> {
  const kind = existing?.kind ?? (str(fd.get("kind")) === "in" ? "in" : "out");
  const docType = existing?.doc_type ?? ((["credit", "debit"].includes(str(fd.get("doc_type"))) ? str(fd.get("doc_type")) : "invoice") as DocType);
  const refInvoiceId = existing ? existing.ref_invoice_id : Number(fd.get("ref_invoice_id")) || null;

  let partyId = Number(fd.get("party_id")) || 0;
  if (!partyId) {
    const name = str(fd.get("party_name"));
    if (!name) return { err: "Липсва фирма." };
    partyId = await findOrCreateParty(t, { name, eik: str(fd.get("eik")), country: fd.get("eu") === "on" ? "EU" : "BG" });
  }
  const country = (await t.query<{ country: string }>("select country from parties where id=$1", [partyId])).rows[0]?.country ?? "BG";
  const reg = (await t.query<{ vat_registered: boolean }>("select vat_registered from settings where id=1")).rows[0]?.vat_registered ?? true;

  // Самоначисляване (протокол) само при покупка от фирма от ЕС от регистрирана фирма.
  const rcRaw = str(fd.get("rc_type"));
  const rcType: RcType | null = kind === "in" && reg && (country !== "BG" ? (rcRaw === "vop" || rcRaw === "services") : rcRaw === "163a") ? rcRaw as RcType : null;

  const category = str(fd.get("category")) || (kind === "out" ? "products" : "other"); // по подразбиране за редовете
  // при самоначисляване ставката е 20% или 9% според реда (0% не е допустима)
  const lines = linesFromForm(fd, kind === "out" && !reg ? { category, rate: 0, reason: "nonreg" } : { category })
    .map((l) => (rcType ? { ...l, vat_rate: l.vat_rate === 9 ? 9 : 20, vat_reason: null } : l));
  if (!lines.length) return { err: "Добавете поне един ред с цена." };
  if (lines.some((l) => !(l.price > 0) && !(l.category === "advance" && l.price < 0))) return { err: "Цената на всеки ред трябва да е положителна. Само ред „Приспадане на аванс“ (вид „Аванс“) може да е с минус." };
  if (lines.reduce((t, l) => t + l.qty * l.price, 0) < 0) return { err: "Приспаднатият аванс е по-голям от стойността на фактурата." };

  let number = str(fd.get("number"));
  if (kind === "out" && !number) number = existing?.number ?? await nextDocNumber(t);
  if (!number) return { err: "Въведете номера на документа." };
  if (kind === "out" && !/^\d{1,10}$/.test(number)) return { err: "Номерът на издадения документ трябва да е до 10 цифри." };
  if (kind === "out" && /^\d+$/.test(number)) number = number.padStart(10, "0");
  if (await duplicateNumber(t, kind, number, partyId, existing?.id)) return { err: kind === "out" ? `Вече има издаден документ с номер ${number}.` : `От този доставчик вече има въведена фактура с номер ${number}.` };

  let protocolNo = existing?.protocol_no ?? null;
  if (rcType && !protocolNo) protocolNo = await nextDocNumber(t);
  if (!rcType) protocolNo = null;

  const date = str(fd.get("date"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { err: "Невалидна дата." };
  const taxDateRaw = str(fd.get("tax_date"));
  if (taxDateRaw && !/^\d{4}-\d{2}-\d{2}$/.test(taxDateRaw)) return { err: "Невалидна дата на данъчното събитие." };
  const taxDate = taxDateRaw && taxDateRaw !== date ? taxDateRaw : null;
  if (refInvoiceId && (await t.query("select 1 from invoices where id=$1 and annulled_at is not null", [refInvoiceId])).rows.length)
    return { err: "Фактурата е анулирана. Към нея не може да се издава известие." };

  // Валута: цените са във валутата; курсът е ръчен или по ЕЦБ/БНБ към датата на документа.
  const currency = /^[A-Z]{3}$/.test(str(fd.get("currency"))) ? str(fd.get("currency")) : "EUR";
  let fxRate = 1;
  if (currency !== "EUR") {
    fxRate = parseFloat(str(fd.get("fx_rate")).replace(/\s/g, "").replace(",", ".")) || 0;
    if (!fxRate) {
      const r = await rateOn(t, date, currency);
      if (!r) {
        const back = existing ? `/invoices/${existing.id}/edit` : refInvoiceId ? `/invoices/${refInvoiceId}/note?type=${docType}` : `/invoices/new${kind === "in" ? "?kind=in" : ""}`;
        return { err: `Няма курс за ${currency} към ${date.split("-").reverse().join(".")}. ${mdLink(`Изтеглете или въведете курса за ${currency} към тази дата`, fxRateHref(currency, date, back))} или напишете курса в полето „Курс“ на фактурата.` };
      }
      fxRate = r.rate;
    }
    if (!(fxRate > 0)) return { err: "Курсът трябва да е положително число." };
  }
  const partialCredit = kind === "in" && fd.get("partial_credit") === "on";
  const paymentMethod = str(fd.get("payment_method")) || "bank";
  if (!isPaymentMethod(paymentMethod)) return { err: "Изберете валиден начин на плащане." };
  return {
    doc: {
      kind, number, partyId, date, due: str(fd.get("due")) || date, description: str(fd.get("description")), category: "",
      lines, docType, refInvoiceId, rcType, protocolNo, currency, fxRate, partialCredit, taxDate, paymentMethod,
      ...(kind === "out" ? { noReceipt: fd.get("no_receipt") === "on" } : {}),
    },
  };
}
