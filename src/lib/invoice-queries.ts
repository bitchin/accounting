import "server-only";
import { db, nextDocNumber } from "./db";
import type { PrefillLine } from "@/app/invoices/new/InvoiceForm";

export async function nextInvoiceNumber() {
  return nextDocNumber(await db());
}

/** Редовете на фактура във вида, който формата очаква (цените без знак). */
export function toPrefillLines(lines: { description: string; unit: string; qty: number; price: number; vat_rate: number; vat_reason: string | null; category: string; cur_price?: number | null; item_id?: number | null; discount_pct?: number | string | null }[]): PrefillLine[] {
  // при фактура във валута формата е във валутата
  return lines.map((l) => ({ description: l.description, unit: l.unit, qty: String(l.qty).replace(".", ","), price: ((l.category === "advance" ? l.cur_price ?? l.price : Math.abs(l.cur_price ?? l.price)) / 100).toFixed(2).replace(".", ","), rate: String(l.vat_rate), reason: l.vat_reason, category: l.category, item_id: l.item_id ? String(l.item_id) : "", discount: Number(l.discount_pct) ? String(Number(l.discount_pct)).replace(".", ",") : "" }));
}
