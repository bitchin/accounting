import { getCompany, listParties } from "@/lib/queries";
import { nextInvoiceNumber } from "@/lib/invoice-queries";
import Notice from "@/components/Notice";
import { fxFormProps } from "@/lib/fx-form";
import InvoiceForm from "./InvoiceForm";
import CostCenterSelect from "@/components/CostCenterSelect";

export const dynamic = "force-dynamic";

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ kind?: string; err?: string }> }) {
  const sp = await searchParams;
  const kind = sp.kind === "in" ? "in" : "out";
  const [parties, c, next, fxp] = await Promise.all([listParties(), getCompany(), nextInvoiceNumber(), fxFormProps()]);
  return <InvoiceForm kind={kind} parties={parties} {...fxp} vatRegistered={c.vat_registered} nextNumber={next} banner={<Notice err={sp.err} />} extra={<CostCenterSelect />} />;
}
