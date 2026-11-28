import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { accounts, docLabel, getEntry } from "@/lib/ledger";
import { sourceHref } from "@/lib/ledger-links";
import { listPartiesFull } from "@/lib/queries";
import { deleteManual, saveManual } from "@/lib/ledger-actions";
import { money } from "@/lib/format";
import EntryForm from "../../EntryForm";
import CostCenterSelect from "@/components/CostCenterSelect";
import Attachments from "@/components/Attachments";

export const dynamic = "force-dynamic";

export default async function EntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; err?: string; edit?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const e = await getEntry(Number(id));
  if (!e) notFound();
  const manual = e.doc_type === "manual";
  const total = e.lines.reduce((s, l) => s + l.debit, 0);
  const [accs, parties] = manual && sp.edit ? await Promise.all([accounts(), listPartiesFull()]) : [[], []];
  return (
    <>
      <Link href="/ledger?tab=journal" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Хронологичен регистър</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Запис № {e.id}</h1>
      <p className="mb-5 text-slate-500">{docLabel(e.doc_type)}{e.doc_no ? ` № ${e.doc_no}` : ""} · {e.date.split("-").reverse().join(".")}{e.party ? ` · ${e.party}` : ""}</p>
      <Notice err={sp.err} ok={sp.saved && "Записът е запазен."} />
      {manual && sp.edit ? (
        <EntryForm mode="manual" action={saveManual} accounts={accs} parties={parties.map((p) => ({ id: p.id, name: p.name }))} extra={<CostCenterSelect entryId={e.id} />}
          initial={{ id: e.id, date: e.date, description: e.description, doc_no: e.doc_no ?? "", party_id: e.party_id, lines: e.lines }} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
          <Card className="overflow-x-auto p-5">
            <p className="mb-3 font-medium">{e.description}</p>
            <table className="w-full whitespace-nowrap text-sm tabular-nums">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Сметка</th><th className="py-2 pl-3">Име</th><th className="py-2 text-right">Дебит</th><th className="py-2 text-right">Кредит</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {e.lines.map((l, i) => (
                  <tr key={i}><td className="py-2 font-mono font-semibold"><Link href={`/ledger/account/${encodeURIComponent(l.account)}`} className="text-emerald-700 hover:underline">{l.account}</Link></td><td className="max-w-[240px] truncate py-2 pl-3">{l.name}</td>
                    <td className="py-2 text-right">{l.debit ? money(l.debit) : ""}</td><td className="py-2 text-right">{l.credit ? money(l.credit) : ""}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t-2 border-slate-200 font-semibold"><td colSpan={2} className="py-2">Общо</td><td className="py-2 text-right">{money(total)}</td><td className="py-2 text-right">{money(total)}</td></tr></tfoot>
            </table>
          </Card>
          <Card className="space-y-3 p-5">
            {manual ? <>
              <Link href={`/ledger/entry/${e.id}?edit=1`} className="flex h-11 items-center justify-center rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Редактирай</Link>
              <ConfirmDelete action={deleteManual} fields={{ id: e.id }} label="Изтрий записа" />
            </> : <>
              <p className="text-sm text-slate-600">Този запис е създаден автоматично от документ. Променя се или се изтрива от самия документ.</p>
              <Link href={sourceHref(e.doc_type, e.doc_id, e.id)} className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"><ExternalLink size={16} />Към документа</Link>
            </>}
          </Card>
          {manual && <div className="lg:col-start-2"><Attachments entity="entry" id={e.id} back={`/ledger/entry/${e.id}`} title="Първичен документ (сканиран)" /></div>}
        </div>
      )}
    </>
  );
}
