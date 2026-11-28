import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import { ART73_KINDS, art73 } from "@/lib/fin-reports";
import { addArt73, deleteArt73 } from "@/lib/report-actions";
import { getCompany, NOW } from "@/lib/queries";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function Art73({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year - 1;
  const [rows, c] = await Promise.all([art73(y), getCompany()]);
  const S = (k: "gross" | "costs" | "insurance" | "tax") => rows.reduce((s, r) => s + r[k], 0);
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title={`Справка по чл. 73, ал. 1 ЗДДФЛ за ${y}`} subtitle={`${c.name}, ЕИК ${c.eik} · изплатени доходи на физически лица · срок 28 февруари ${y + 1}`}
        action={<div className="flex gap-2"><a href={`/reports/art73/txt?y=${y}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50 print:hidden"><Download size={16} />TXT</a><ExcelLink r="art73" params={{ y }} /><PrintButton word={false} /></div>} />
      <div className="mb-4 flex gap-2 print:hidden">{[NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/reports/art73?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
      <Notice err={sp.err} ok={sp.saved && "Добавено."} />
      <Card className="overflow-x-auto p-5">
        <table className="w-full whitespace-nowrap text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3 font-medium">Лице</th><th className="pr-3 font-medium">ЕГН</th><th className="pr-3 font-medium">Вид доход</th><th className="text-right font-medium">Доход</th><th className="text-right font-medium">Норм. разходи</th><th className="text-right font-medium">Осигуровки</th><th className="text-right font-medium">Удържан данък</th><th /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => (
              <tr key={i}><td className="py-2 pr-3">{r.name}<span className="block text-xs text-slate-500">{r.source}</span></td><td className="pr-3 font-mono text-xs">{r.egn || <span className="font-sans text-amber-700">липсва</span>}</td><td className="pr-3">{ART73_KINDS[r.kind].label}</td>
                <td className="text-right tabular-nums">{money(r.gross)}</td><td className="text-right tabular-nums">{money(r.costs)}</td><td className="text-right tabular-nums">{money(r.insurance)}</td><td className="text-right tabular-nums">{money(r.tax)}</td>
                <td className="pl-2 print:hidden">{r.id && <ConfirmDelete small action={deleteArt73} fields={{ id: r.id, year: y }} label="Изтрий" warning="Изтриване?" />}</td></tr>
            ))}
            <tr className="font-semibold"><td className="py-2" colSpan={3}>Общо ({rows.length})</td><td className="text-right tabular-nums">{money(S("gross"))}</td><td className="text-right tabular-nums">{money(S("costs"))}</td><td className="text-right tabular-nums">{money(S("insurance"))}</td><td className="text-right tabular-nums">{money(S("tax"))}</td><td /></tr>
          </tbody>
        </table>
        {!rows.length && <p className="mt-2 text-sm text-slate-500">Няма изплатени доходи на физически лица за {y}.</p>}
      </Card>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0 print:hidden">
        <Card className="p-5">
          <h2 className="font-semibold">Добави доход (напр. наем към физическо лице)</h2>
          <form action={addArt73} className="mt-3 grid grid-cols-2 gap-3">
            <input type="hidden" name="year" value={y} />
            <label className="col-span-2 text-sm">Име<input name="name" required className={input + " mt-1"} /></label>
            <label className="text-sm">ЕГН<input name="egn" required inputMode="numeric" className={input + " mt-1"} /></label>
            <label className="text-sm">Вид<select name="kind" defaultValue="rent" className={input + " mt-1"}>{Object.entries(ART73_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
            <label className="text-sm">Брутна сума за годината, €<input name="gross" required inputMode="decimal" className={input + " mt-1"} /></label>
            <label className="text-sm">Удържан данък, €<input name="tax" inputMode="decimal" className={input + " mt-1"} /></label>
            <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Добави</button>
          </form>
        </Card>
        <Explain title="Какво е тази справка">До 28 февруари всяка фирма подава в НАП справка за доходите, изплатени през миналата година на физически лица извън трудовите договори: хонорари, наеми, дивиденти. Гражданските договори и дивидентите се взимат автоматично. Файлът TXT е ориентировъчен: проверете формата в портала на НАП преди подаване.</Explain>
      </div>
    </>
  );
}
