import "server-only";
import type { vatLocked } from "./db";

/** Пречки документът да бъде анулиран или изтрит (плащания, известия, активи, склад). */
export async function invoiceBlockers(t: Parameters<typeof vatLocked>[0], id: number): Promise<string> {
  if ((await t.query("select 1 from payments where invoice_id=$1 and fiscal_id is not null", [id])).rows.length) return "Фактурата е отметната в отчета от касовия апарат (с касов бон). Първо махнете отметката ѝ там.";
  if ((await t.query("select 1 from payments where invoice_id=$1", [id])).rows.length) return "По документа има плащания. Първо ги изтрийте от раздел Банка или Каса.";
  if ((await t.query("select 1 from offsets where out_invoice_id=$1 or in_invoice_id=$1", [id])).rows.length) return "Документът участва в прихващане. Първо изтрийте прихващането.";
  if ((await t.query("select 1 from invoices where ref_invoice_id=$1 and annulled_at is null", [id])).rows.length) return "Към фактурата има кредитно или дебитно известие. Първо анулирайте известието.";
  if ((await t.query("select 1 from assets where invoice_id=$1", [id])).rows.length) return "По документа е заведен дълготраен актив. Първо изтрийте актива.";
  if ((await t.query("select 1 from stock_moves where invoice_id=$1 and coalesce(source,'')<>'auto'", [id])).rows.length) return "По документа има движение в склада. Първо изтрийте движението.";
  if ((await t.query("select 1 from fx_reval_lines where invoice_id=$1", [id])).rows.length) return "По документа има осчетоводена курсова разлика. Първо изтрийте преоценката.";
  return "";
}
