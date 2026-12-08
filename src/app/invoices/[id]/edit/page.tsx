import { stockFormProps } from "@/lib/stock-form";
import { db } from "@/lib/db";
import { notFound, redirect } from "next/navigation";
import { getCompany, getInvoice, listParties } from "@/lib/queries";
import { toPrefillLines } from "@/lib/invoice-queries";
import { DOC_LABEL } from "@/lib/invoice-lines";
import Notice from "@/components/Notice";
import { fxFormProps } from "@/lib/fx-form";
import InvoiceForm from "../../new/InvoiceForm";
import CostCenterSelect from "@/components/CostCenterSelect";
import { openVatMonth } from "@/lib/places";

export const dynamic = "force-dynamic";

export default async function EditInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const i = await getInvoice(Number(id));
  if (!i) notFound();
  if ((i.doc_type as string) === "customs") redirect(`/vat/import?edit=${i.id}`);
  if (i.locked) redirect(`/invoices/${i.id}?err=${encodeURIComponent(`Месецът е приключен по ДДС. ${openVatMonth(i.date).replace(/^п/, "П")}.`)}`);
  const c = await getCompany();
  const autoStock = i.kind === "out" && (await (await db()).query("select 1 from stock_moves where invoice_id=$1 and source='auto'", [i.id])).rows.length > 0;
  const note = i.doc_type !== "invoice" && i.ref ? { type: i.doc_type as "credit" | "debit", refId: i.ref.id, refNumber: i.ref.number, refDate: i.ref.date, partyName: i.party } : undefined;
  return (
    <InvoiceForm kind={i.kind} parties={await listParties()} editId={i.id} {...await fxFormProps()} {...await stockFormProps()} autoStockOn={autoStock} extra={<CostCenterSelect invoiceId={i.id} />} banner={<Notice err={sp.err} />} vatRegistered={c.vat_registered} note={note} docLabel={DOC_LABEL[i.doc_type].toLowerCase()}
      prefill={{ partyId: String(i.party_id), partyName: "", eik: "", foreign: i.country !== "BG", number: i.number, description: i.description, category: i.category,
        price: (Math.abs(i.net) / 100).toFixed(2), date: i.date, due: i.due, rate: String(i.vat_rate), lines: toPrefillLines(i.lines), rcType: i.rc_type, currency: i.currency, fxRate: String(i.fx_rate).replace(".", ","), partialCredit: i.partial_credit, paymentMethod: i.payment_method, noReceipt: i.no_receipt, taxDate: i.tax_date ?? undefined }} />
  );
}
