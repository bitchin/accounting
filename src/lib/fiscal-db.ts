import "server-only";
// Запис и осчетоводяване на отчет от касов апарат.
import type { PGlite } from "@electric-sql/pglite";
import { audit, post, unpost, vatLocked } from "./db";
import { fiscalProblems, fiscalTotals, REVENUE_ACCOUNTS, type FiscalAmounts } from "./fiscal";

export type FiscalInput = {
  device: string; fm: string; dateFrom: string; dateTo: string; firstBlock: string; lastBlock: string;
  amounts: FiscalAmounts; account: string; note: string;
};
export type FiscalRow = { id: number; device: string; fm: string; date_from: string; date_to: string; first_block: string; last_block: string; amounts: FiscalAmounts; account: string; note: string | null };
export const FISCAL_SELECT = "select id, device, fm, date_from::text, date_to::text, first_block, last_block, amounts, account, note from fiscal_reports";

/** Записва (нов или променен) отчет и го осчетоводява: Дт 501 (в брой) и 503 (с карта) / Кт приходи и 4532. Връща id. */
export async function writeFiscal(t: Pick<PGlite, "query">, id: number | null, v: FiscalInput, by: string): Promise<number> {
  const isNew = !id;
  const problems = fiscalProblems(v.amounts, { from: v.dateFrom, to: v.dateTo });
  if (problems.length) throw new Error(problems[0]);
  const account = REVENUE_ACCOUNTS.some(([a]) => a === v.account) ? v.account : "704";
  if (await vatLocked(t, v.dateTo)) throw new Error("ДДС месецът на отчета е приключен. Отворете го отново от раздел ДДС, ако наистина трябва.");
  // същият касов апарат за застъпващ се период: почти сигурно двойно въвеждане
  const dup = (await t.query<{ id: number }>(
    "select id from fiscal_reports where id<>$1 and device=$2 and $2<>'' and date_from<=$4 and date_to>=$3 limit 1", [id ?? 0, v.device, v.dateFrom, v.dateTo])).rows[0];
  if (dup) throw new Error(`За касов апарат ${v.device} вече има отчет за част от този период (№ ${dup.id}). Отворете него, вместо да въвеждате втори.`);
  const vals = [v.device.trim(), v.fm.trim(), v.dateFrom, v.dateTo, v.firstBlock.trim(), v.lastBlock.trim(), JSON.stringify(v.amounts), account, v.note.trim() || null];
  if (id) {
    const old = (await t.query<{ date_to: string }>("select date_to::text from fiscal_reports where id=$1", [id])).rows[0];
    if (!old) throw new Error("Отчетът не е намерен.");
    if (await vatLocked(t, old.date_to)) throw new Error("ДДС месецът на отчета е приключен.");
    await unpost(t, "fiscal", id);
    await t.query("update fiscal_reports set device=$2, fm=$3, date_from=$4, date_to=$5, first_block=$6, last_block=$7, amounts=$8, account=$9, note=$10 where id=$1", [id, ...vals]);
  } else {
    id = (await t.query<{ id: number }>("insert into fiscal_reports (device, fm, date_from, date_to, first_block, last_block, amounts, account, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", vals)).rows[0].id;
  }
  const x = fiscalTotals(v.amounts);
  const bg = (d: string) => d.split("-").reverse().join(".");
  await post(t, v.dateTo, "fiscal", id, `Продажби през касов апарат ${v.device} за ${bg(v.dateFrom)}–${bg(v.dateTo)}`.replace(/\s+/g, " "),
    [["501", x.cash, 0], ["503", x.card, 0], [account, 0, x.base], ["4532", 0, x.vat]]);
  await audit(t, isNew ? "create" : "update", "fiscal", id, { device: v.device, from: v.dateFrom, to: v.dateTo, total: x.total, vat: x.vat, by });
  return id;
}

export type ReceiptInvoice = { number: string; date: string; base: number; vat: number };

/** Издадените фактури (частта им по 20%) за периода, за които е издаден и касов бон: всички без отбелязаните „без касов бон“.
 *  Тези продажби са и в оборота на касовия апарат, и в дневника като фактури, затова се изваждат от отчета. */
export async function receiptInvoices(t: Pick<PGlite, "query">, from: string, to: string): Promise<ReceiptInvoice[]> {
  return (await t.query<ReceiptInvoice>(`
    select i.number, i.date::text, sum(l.net)::int base, sum(l.vat)::int vat
    from invoices i join invoice_lines l on l.invoice_id=i.id
    where i.kind='out' and i.annulled_at is null and not i.no_receipt and l.vat_rate=20 and i.date between $1 and $2
    group by i.id, i.number, i.date order by i.date, i.number`, [from, to])).rows;
}

export async function invoicedWithReceipt(t: Pick<PGlite, "query">, from: string, to: string) {
  const list = await receiptInvoices(t, from, to);
  return { base: list.reduce((a, r) => a + r.base, 0), vat: list.reduce((a, r) => a + r.vat, 0), numbers: list.map((r) => r.number) };
}
