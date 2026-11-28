import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { fmtCur, fmtRate, openFxInvoices, rateOn, toEur } from "@/lib/fx";
import { deleteReval, runReval } from "@/lib/fx-actions";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const monthEnd = (d: string) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10); };

export default async function Revalue({ searchParams }: { searchParams: Promise<{ date?: string; err?: string; done?: string }> }) {
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : monthEnd(NOW.date);
  const pg = await db();
  const open = await openFxInvoices(pg, date);
  const preview = await Promise.all(open.map(async (r) => {
    const rt = await rateOn(pg, date, r.currency);
    return { ...r, rate: rt?.rate ?? null, diff: rt ? toEur(r.openCur, rt.rate) - r.book : null };
  }));
  const book504 = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='504' and j.date <= $1", [date])).rows[0].s);
  const runs = (await pg.query<{ id: number; date: string; n: number; gain: number; loss: number }>(`
    select r.id, r.date::text, (select count(*) from fx_reval_lines l where l.reval_id=r.id)::int n,
      coalesce((select sum(credit) from journal j join journal_lines l on l.entry_id=j.id where j.doc_type='fxreval' and j.doc_id=r.id and l.account='724'),0)::int gain,
      coalesce((select sum(debit) from journal j join journal_lines l on l.entry_id=j.id where j.doc_type='fxreval' and j.doc_id=r.id and l.account='624'),0)::int loss
    from fx_reval r order by r.date desc`)).rows;
  const effect = (r: (typeof preview)[number]) => r.diff == null ? 0 : r.kind === "out" ? r.diff : -r.diff;
  const total = preview.reduce((s, r) => s + effect(r), 0);
  return (
    <>
      <Link href="/fx" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Валутни курсове</Link>
      <PageHeader title="Преоценка на валутни позиции" subtitle="Неплатени фактури във валута и валутна сметка, преизчислени по курса към дата" />
      <Notice err={sp.err} ok={sp.done && "Преоценката е осчетоводена: положителните разлики по сметка 724, отрицателните по 624."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5">
            <form className="flex flex-wrap items-end gap-3">
              <label className="text-sm">Към дата<DateInput name="date" defaultValue={date} className={input + " mt-1"} /></label>
              <button className="h-12 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи</button>
            </form>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 font-medium">Фактура</th><th className="font-medium">Неплатено</th><th className="text-right font-medium">По книги</th><th className="text-right font-medium">Курс</th><th className="text-right font-medium">Разлика</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3"><Link href={`/invoices/${r.id}`} className="font-medium hover:underline">{r.kind === "out" ? "Вземане" : "Задължение"} · {r.number}</Link><span className="block text-xs text-slate-500">{r.party} · {shortDate(r.date)}</span></td>
                      <td className="pr-3 tabular-nums">{fmtCur(r.openCur, r.currency)}</td>
                      <td className="pr-3 text-right tabular-nums">{money(r.book)}</td>
                      <td className="pr-3 text-right tabular-nums">{r.rate ? fmtRate(r.rate) : <span className="text-amber-700">няма курс</span>}</td>
                      <td className={"text-right tabular-nums " + (effect(r) > 0 ? "text-emerald-700" : effect(r) < 0 ? "text-rose-700" : "")}>{r.diff == null ? "—" : `${effect(r) > 0 ? "+" : effect(r) < 0 ? "−" : ""}${money(Math.abs(effect(r)))}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.length === 0 && <p className="py-3 text-sm text-slate-500">Няма неплатени фактури във валута към тази дата.</p>}
            </div>
            {preview.length > 0 && <p className="mt-3 text-sm">Ефект върху печалбата: <b className={total >= 0 ? "text-emerald-700" : "text-rose-700"}>{total >= 0 ? "+" : "−"}{money(Math.abs(total))}</b></p>}
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold">Направени преоценки</h2>
            {runs.length === 0 ? <p className="mt-2 text-sm text-slate-500">Още няма.</p> : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {runs.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{shortDate(r.date)} {r.date.slice(0, 4)} · {r.n} позиции · <span className="text-emerald-700">+{money(r.gain)}</span> / <span className="text-rose-700">−{money(r.loss)}</span></span><ConfirmDelete small action={deleteReval} fields={{ id: r.id }} label="Изтрий" warning="Записите ще се изтрият." /></li>)}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Осчетоводи преоценката</h2>
            <form action={runReval} className="mt-3 space-y-3">
              <input type="hidden" name="date" value={date} />
              <p className="text-sm text-slate-600">Към {shortDate(date)} {date.slice(0, 4)}. Сметка 504 по книги: <b>{money(book504)}</b>.</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-500">Валута по 504<input name="ccy504" placeholder="USD" maxLength={3} className={input + " mt-1 uppercase"} /></label>
                <label className="text-xs text-slate-500">Наличност във валутата<input name="cur504" inputMode="decimal" placeholder="по извлечение" className={input + " mt-1"} /></label>
              </div>
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Преоцени и осчетоводи</button>
            </form>
          </Card>
          <Explain title="Кога се прави">
            Задължително към 31 декември, по желание в края на всеки месец. Вземанията и задълженията във валута се преизчисляват по курса към датата. Разликата е финансов приход или разход и влиза в печалбата. При окончателното плащане остатъчната разлика се записва от страницата на фактурата.
          </Explain>
        </div>
      </div>
    </>
  );
}
