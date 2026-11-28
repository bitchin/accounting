import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Copy, ExternalLink, RotateCcw } from "lucide-react";
import { Badge, Card, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { accounts, docLabel, getEntry } from "@/lib/ledger";
import { sourceHref } from "@/lib/ledger-links";
import { listPartiesFull, NOW } from "@/lib/queries";
import { db, lockedUntil, vatLocked } from "@/lib/db";
import { deleteStorno, stornoEntry } from "@/lib/acc-tools-actions";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";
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
  const manual = e.doc_type === "manual", storno = e.doc_type === "storno";
  const total = e.lines.reduce((s, l) => s + l.debit, 0);
  const pg = await db();
  const lu = await lockedUntil(pg);
  // датата по подразбиране: на самия запис, освен ако периодът му е заключен или месецът е приключен по ДДС (за сметки 453)
  const vatHit = e.lines.some((l) => l.account.startsWith("453")) && await vatLocked(pg, e.date);
  const stornoDate = (!lu || e.date > lu) && !vatHit ? e.date : NOW.date;
  const neg = (c: number) => cx(c < 0 && "text-rose-600");
  const [accs, parties] = manual && sp.edit ? await Promise.all([accounts(), listPartiesFull()]) : [[], []];
  return (
    <>
      <Link href="/ledger?tab=journal" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Хронологичен регистър</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Запис № {e.id}</h1>
      <p className="mb-5 text-slate-500">{docLabel(e.doc_type)}{e.doc_no ? ` № ${e.doc_no}` : ""} · {e.date.split("-").reverse().join(".")}{e.party ? ` · ${e.party}` : ""}</p>
      {(e.reversed_by || e.reverses_id) && <div className="mb-4 flex flex-wrap gap-2">
        {e.reversed_by && <Link href={`/ledger/entry/${e.reversed_by}`}><Badge tone="red"><RotateCcw size={12} />Сторниран със запис № {e.reversed_by}</Badge></Link>}
        {e.reverses_id && <Link href={`/ledger/entry/${e.reverses_id}`}><Badge tone="violet"><RotateCcw size={12} />Сторно на запис № {e.reverses_id}</Badge></Link>}
      </div>}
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
                    <td className={cx("py-2 text-right", neg(l.debit))}>{l.debit ? money(l.debit) : ""}</td><td className={cx("py-2 text-right", neg(l.credit))}>{l.credit ? money(l.credit) : ""}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t-2 border-slate-200 font-semibold"><td colSpan={2} className="py-2">Общо</td><td className={cx("py-2 text-right", neg(total))}>{money(total)}</td><td className={cx("py-2 text-right", neg(total))}>{money(total)}</td></tr></tfoot>
            </table>
          </Card>
          <div className="space-y-4">
          <Card className="space-y-3 p-5">
            {storno ? <>
              <p className="text-sm text-slate-600">Това е сторно запис. Той отменя запис № {e.reverses_id}. Ако е направен по грешка, изтрийте го и оригиналът отново е в сила.</p>
              <ConfirmDelete action={deleteStorno} fields={{ id: e.id }} label="Изтрий сторното" warning="Оригиналът ще е отново в сила." />
            </> : manual && !e.reversed_by ? <>
              <Link href={`/ledger/entry/${e.id}?edit=1`} className="flex h-11 items-center justify-center rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Редактирай</Link>
              <ConfirmDelete action={deleteManual} fields={{ id: e.id }} label="Изтрий записа" />
            </> : manual ? <p className="text-sm text-slate-600">Записът е сторниран, затова не се редактира. Ако сторното е грешка, изтрийте първо него.</p> : <>
              <p className="text-sm text-slate-600">Този запис е създаден автоматично от документ. Променя се или се изтрива от самия документ.</p>
              <Link href={sourceHref(e.doc_type, e.doc_id, e.id)} className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"><ExternalLink size={16} />Към документа</Link>
            </>}
            {!storno && <Link href={`/ledger/new?copy=${e.id}`} className="flex items-center gap-2 text-sm font-semibold text-slate-700 hover:underline"><Copy size={16} />Копирай като нов ръчен запис</Link>}
          </Card>
          {!storno && !e.reversed_by && e.doc_type !== "opening" && (
            <Card id="storno" className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><RotateCcw size={18} className="text-rose-600" />Сторно</h2>
              <p className="mt-1 text-sm text-slate-600">Отменя записа с нов запис със същите суми. Оригиналът остава в регистъра, а двата заедно дават нула. Така се поправя грешка в заключен период: сторното е с дата в отворения период.</p>
              {!manual && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-100">Записът е от документ. Ако периодът е отворен, по-добре поправете самия документ. След сторно документът не може да се променя, докато сторното съществува.</p>}
              <form action={stornoEntry} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={e.id} />
                <label className="block text-sm">Дата на сторното<DateInput name="date" defaultValue={stornoDate} className={input + " mt-1 h-11"} /></label>
                <fieldset className="space-y-1.5 text-sm">
                  <label className="flex items-start gap-2"><input type="radio" name="mode" value="red" defaultChecked className="mt-1" /><span><b>Червено сторно</b> (с минус): същите сметки с отрицателни суми. Оборотите се връщат, все едно грешката не е имало.</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="mode" value="black" className="mt-1" /><span><b>Обратен запис</b>: сметките са разменени (Дт ↔ Кт). Оборотите се увеличават и с двата записа.</span></label>
                </fieldset>
                <label className="block text-sm">Причина<input name="reason" placeholder="напр. грешна сметка" className={input + " mt-1 h-11"} /></label>
                <div className="flex flex-col gap-2">
                  <button className="h-11 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700">Сторнирай</button>
                  <button name="then" value="copy" className="h-11 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Сторнирай и въведи верния запис</button>
                </div>
              </form>
            </Card>
          )}
          </div>
          {manual && <div className="lg:col-start-2"><Attachments entity="entry" id={e.id} back={`/ledger/entry/${e.id}`} title="Първичен документ (сканиран)" /></div>}
        </div>
      )}
    </>
  );
}
