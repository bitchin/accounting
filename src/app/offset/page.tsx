import Link from "next/link";
import { ArrowLeft, ArrowLeftRight } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { listOffsets, offsetCandidates } from "@/lib/banking";
import { deleteOffset, saveOffset } from "@/lib/banking-actions";
import RowMenu from "@/components/RowMenu";
import { NOW } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Offset({ searchParams }: { searchParams: Promise<{ party?: string; all?: string; err?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const [cand, done] = await Promise.all([offsetCandidates(), listOffsets()]);
  const both = new Map<number, string>();
  for (const c of cand) if (cand.some((d) => d.party_id === c.party_id && d.kind !== c.kind)) both.set(c.party_id, c.party);
  const three = sp.all === "1";
  const party = Number(sp.party) || (three ? 0 : [...both.keys()][0] || 0);
  const outs = cand.filter((c) => c.kind === "out" && (three || c.party_id === party));
  const ins = cand.filter((c) => c.kind === "in" && (three || c.party_id === party));
  return (
    <>
      <Link href="/bank" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Банка</Link>
      <PageHeader title="Прихващане" subtitle="Когато една фирма ви дължи и вие дължите на нея, двете задължения се погасяват без превод" />
      <Notice err={sp.err} ok={sp.deleted && "Прихващането е изтрито."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-5">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
            {[...both].map(([id, name]) => <Link key={id} href={`/offset?party=${id}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", !three && id === party ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{name}</Link>)}
            <Link href="/offset?all=1" className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", three ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>Между три фирми</Link>
          </div>
          {!three && both.size === 0 ? <Card className="p-5 text-sm text-slate-600">Няма фирма, която едновременно ви дължи и на която дължите. Ако има тристранно споразумение, изберете „Между три фирми“.</Card> : (
            <Card className="p-5">
              <form action={saveOffset} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="text-sm sm:col-span-2">Вземане (продажба, клиентът ви дължи)<select name="out_invoice_id" required className={input + " mt-1"}>{outs.map((c) => <option key={c.id} value={c.id}>{c.party} · ф-ра {c.number} · остава {money(c.left)}</option>)}</select></label>
                <label className="text-sm sm:col-span-2">Задължение (покупка, вие дължите)<select name="in_invoice_id" required className={input + " mt-1"}>{ins.map((c) => <option key={c.id} value={c.id}>{c.party} · ф-ра {c.number} · остава {money(c.left)}</option>)}</select></label>
                <label className="text-sm">Сума, € (празно = максималната)<input name="amount" inputMode="decimal" className={input + " mt-1"} /></label>
                <label className="text-sm">Дата<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
                {three && <label className="text-sm sm:col-span-2">Тристранно споразумение (№, дата)<input name="third_party" required placeholder="напр. Споразумение № 3 от 20.11.2026" className={input + " mt-1"} /></label>}
                <label className="text-sm sm:col-span-2">Бележка<input name="note" className={input + " mt-1"} /></label>
                <button disabled={!outs.length || !ins.length} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 sm:col-span-2"><ArrowLeftRight size={18} />Прихвани и състави протокол</button>
              </form>
            </Card>
          )}
          {done.length > 0 && (
            <Card className="divide-y divide-slate-100">
              <h2 className="p-4 font-semibold md:px-5">Направени прихващания</h2>
              {done.map((o) => (
                <div key={o.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50 md:pr-4">
                  <Link href={`/offset/${o.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 p-4 text-sm md:px-5"><span className="min-w-0"><span className="block truncate font-medium">{o.out_party}{o.in_party !== o.out_party ? ` ↔ ${o.in_party}` : ""}</span><span className="text-slate-500">{shortDate(o.date)} · ф-ра {o.out_number} срещу ф-ра {o.in_number}</span></span><span className="font-semibold tabular-nums">{money(o.amount)}</span></Link>
                  <RowMenu label={`Действия за прихващане ${o.id}`} actions={[
                    { label: "Протокол за печат", href: `/offset/${o.id}`, icon: "print", primary: true },
                    { label: "Изтрий", action: deleteOffset, fields: { id: o.id }, danger: true, confirm: "Записът и протоколът ще се премахнат." },
                  ]} />
                </div>
              ))}
            </Card>
          )}
        </div>
        <Explain title="Какво ще стане">
          Записва се Дт 401 Доставчици / Кт 411 Клиенти. Двете фактури се намаляват с прихванатата сума, точно както при плащане. Получавате протокол за прихващане за подпис от двете страни (чл. 103 ЗЗД). Между три фирми е нужно писмено споразумение.
        </Explain>
      </div>
    </>
  );
}
