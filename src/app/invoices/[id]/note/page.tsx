import { notFound, redirect } from "next/navigation";
import { getCompany, getInvoice, listParties } from "@/lib/queries";
import { toPrefillLines } from "@/lib/invoice-queries";
import Notice from "@/components/Notice";
import { fxFormProps } from "@/lib/fx-form";
import InvoiceForm from "../../new/InvoiceForm";

export const dynamic = "force-dynamic";

/** Кредитно или дебитно известие към фактура, с попълнени редове от нея. */
export default async function NewNote({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ type?: string; err?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const i = await getInvoice(Number(id));
  if (!i) notFound();
  if (i.doc_type !== "invoice") redirect(`/invoices/${i.id}?err=${encodeURIComponent("Известие се издава само към фактура.")}`);
  const type = sp.type === "debit" ? "debit" : "credit";
  const c = await getCompany();
  return (
    <InvoiceForm kind={i.kind} parties={await listParties()} banner={<Notice err={sp.err} />} vatRegistered={c.vat_registered} {...await fxFormProps()}
      note={{ type, refId: i.id, refNumber: i.number, refDate: i.date, partyName: i.party }}
      prefill={{ partyId: String(i.party_id), partyName: i.party, eik: i.eik ?? "", foreign: i.country !== "BG", number: "", description: "", category: i.category,
        price: "", date: "", due: "", rate: String(i.vat_rate), lines: type === "credit" ? toPrefillLines(i.lines) : [], rcType: i.rc_type, currency: i.currency, fxRate: String(i.fx_rate).replace(".", ","), partialCredit: i.partial_credit, paymentMethod: i.payment_method }} />
  );
}
