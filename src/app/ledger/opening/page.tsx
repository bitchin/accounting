import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import { accounts, openingBalances } from "@/lib/ledger";
import { saveOpening } from "@/lib/ledger-actions";
import { NOW } from "@/lib/queries";
import EntryForm from "../EntryForm";

export const dynamic = "force-dynamic";

export default async function Opening({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const sp = await searchParams;
  const [accs, ob] = await Promise.all([accounts(), openingBalances()]);
  const lines = ob.rows.map((r) => ({ account: r.account, debit: r.s > 0 ? r.s : 0, credit: r.s < 0 ? -r.s : 0 }));
  return (
    <>
      <Link href="/ledger" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Счетоводство</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">Начални салда</h1>
      <Notice ok={sp.saved && "Началните салда са запазени."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <EntryForm mode="opening" action={saveOpening} accounts={accs} initial={{ date: ob.date ?? `${NOW.year}-01-01`, lines }} />
        <Explain title="Какво са началните салда">
          Когато фирмата преминава към тази програма от друга, тук въвеждате крайните салда от последната оборотна ведомост: колко пари има в банката и касата, колко дължат клиентите, капитала, печалбата от минали години и т.н. Активите обикновено са с дебитно салдо, пасивите и капиталът с кредитно. Общо дебит и кредит трябва да са равни.
        </Explain>
      </div>
    </>
  );
}
