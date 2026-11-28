import { listInvoices } from "@/lib/queries";
import PaymentForm from "../../bank/new/PaymentForm";

export const dynamic = "force-dynamic";

export default async function NewCash({ searchParams }: { searchParams: Promise<{ invoice?: string; err?: string }> }) {
  const sp = await searchParams;
  const open = (await listInvoices()).filter((i) => i.status !== "paid").map((i) => ({ id: i.id, kind: i.kind, label: `${i.party} · ф-ра ${i.number}`, left: i.net + i.vat - i.paid }));
  return <PaymentForm cash open={open} preselect={sp.invoice} err={sp.err} />;
}
