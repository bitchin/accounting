import { listInvoices } from "@/lib/queries";
import { listBankAccounts } from "@/lib/banking";
import PaymentForm from "./PaymentForm";

export const dynamic = "force-dynamic";

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ invoice?: string; err?: string; acc?: string; other?: string }> }) {
  const sp = await searchParams;
  const pre = sp.invoice;
  const open = (await listInvoices()).filter((i) => i.status !== "paid").map((i) => ({ id: i.id, kind: i.kind, label: `${i.party} · ф-ра ${i.number}`, left: i.net + i.vat - i.paid }));
  const accounts = (await listBankAccounts()).map((a) => ({ code: a.code, name: a.name + (a.currency !== "EUR" ? ` (${a.currency})` : "") }));
  return <PaymentForm open={open} preselect={pre} err={sp.err} accounts={accounts} account={sp.acc} otherAccount={sp.other} />;
}
