import { purchaseInvoicesForAssets } from "@/lib/queries";
import AssetForm from "./AssetForm";

export const dynamic = "force-dynamic";

export default async function NewAsset({ searchParams }: { searchParams: Promise<{ err?: string; invoice?: string }> }) {
  const sp = await searchParams;
  const invoices = await purchaseInvoicesForAssets();
  return <AssetForm invoices={invoices} err={sp.err} preselect={sp.invoice} />;
}
