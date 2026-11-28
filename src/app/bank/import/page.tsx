import ImportClient from "./ImportClient";
import { listBankAccounts } from "@/lib/banking";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const accounts = (await listBankAccounts()).map((a) => ({ code: a.code, name: `${a.name}${a.iban ? ` · ${a.iban}` : ""}` }));
  return <ImportClient accounts={accounts} />;
}
