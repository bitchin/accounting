import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu from "@/components/RowMenu";
import { annualTax } from "@/lib/payroll-annual";
import { postAnnualTax } from "@/lib/payroll-ext-actions";
import { NOW } from "@/lib/queries";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function AnnualTax({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; posted?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || (NOW.month === 1 ? NOW.year - 1 : NOW.year);
  const { rows, approved } = await annualTax(y);
  const S = (k: "taxable" | "withheld" | "due" | "diff") => rows.reduce((t, r) => t + r[k], 0);
  return (
    <>
      <Link href={`/payroll?p=${y}-12`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title={`Годишно преизчисляване на данъка за ${y}`} subtitle="По чл. 49 ЗДДФЛ: със заплатата за декември или до края на януари"
        action={<form className="flex gap-2"><input type="number" name="y" defaultValue={y} aria-label="Година" className={input + " h-11 w-28"} /><button className="h-11 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи</button></form>} />
      <Notice err={sp.err} ok={sp.posted && `Записани са ${sp.posted} корекции на данъка. Те ще влязат в заплатите, когато ги одобрите.`} />
      {approved < 12 && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">Одобрени са {approved} от 12 месеца. За неодобрените сумите са предварителни.</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <form action={postAnnualTax} className="space-y-4">
          <input type="hidden" name="year" value={y} />
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs text-slate-500"><tr>{["", "Служител", "Месеци", "Облагаем доход", "Облекчения, €", "Дължим данък", "Удържан", "Разлика", ""].map((h, i) => <th key={i} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className={r.eligible ? "" : "text-slate-400"}>
                    <td className="px-3"><input type="checkbox" name="emp" value={r.id} defaultChecked={r.eligible && r.diff !== 0} disabled={!r.eligible} aria-label={`Преизчисли за ${r.name}`} className="h-5 w-5 rounded" /></td>
                    <td className="px-3 py-2.5 font-medium">{r.name}{!r.eligible && <span className="block text-xs font-normal">не е на договор към 31.12, подава сам декларация</span>}</td>
                    <td className="px-3">{r.months}</td>
                    <td className="px-3 text-right tabular-nums">{money(r.taxable)}</td>
                    <td className="px-3"><input name={`relief_${r.id}`} inputMode="decimal" placeholder="0" aria-label={`Облекчения за ${r.name}`} className={input + " h-10 w-28"} /></td>
                    <td className="px-3 text-right tabular-nums">{money(r.due)}</td>
                    <td className="px-3 text-right tabular-nums">{money(r.withheld)}</td>
                    <td className="px-3 text-right font-semibold tabular-nums">{r.diff > 0 ? "+" : r.diff < 0 ? "−" : ""}{money(Math.abs(r.diff))}{r.posted !== 0 && <span className="block text-xs font-normal text-emerald-700">записано {money(r.posted)}</span>}</td>
                    <td className="px-3"><RowMenu label={`Действия за ${r.name}`} slots={1} actions={[
                      { label: "Служебна бележка (чл. 45)", href: `/payroll/reports?r=note&y=${y}&e=${r.id}`, icon: "doc", primary: true },
                      { label: "Фиш за декември", href: `/payroll/slip?p=${y}-12&e=${r.id}`, icon: "wallet" },
                      { label: "Служителят", href: `/employees/${r.id}`, icon: "view" },
                    ]} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t border-slate-300 font-semibold"><td /><td className="px-3 py-2">Общо</td><td /><td className="px-3 text-right tabular-nums">{money(S("taxable"))}</td><td /><td className="px-3 text-right tabular-nums">{money(S("due"))}</td><td className="px-3 text-right tabular-nums">{money(S("withheld"))}</td><td className="px-3 text-right tabular-nums">{money(S("diff"))}</td><td /></tr></tfoot>
            </table>
          </Card>
          {rows.length === 0 ? <Card className="p-5 text-sm text-slate-600">Няма заплати за {y} г.</Card> : (
            <Card className="flex flex-wrap items-end gap-3 p-5">
              <label className="text-sm">Включи разликата в заплатата за<select name="p" defaultValue={`${y}-12`} className={input + " mt-1"}><option value={`${y}-12`}>декември {y}</option><option value={`${y + 1}-01`}>януари {y + 1}</option></select></label>
              <button className="h-12 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запиши корекциите на данъка</button>
              <p className="w-full text-xs text-slate-500">Плюс значи доудържане от заплатата, минус значи връщане на служителя. Повторното записване заменя предишното. Облекченията (напр. за деца) се въвеждат по декларация от служителя.</p>
            </Card>
          )}
        </form>
        <Explain title="Кога се прави">
          Работодателят преизчислява годишния данък на служителите, които работят при него към 31 декември, ако не подават сами годишна декларация. Разликата се доудържа или връща със заплатата за декември или до края на януари. При плосък данък 10% разликите обикновено са от закръгляния, освен ако има облекчения. Служебната бележка по чл. 45 се дава при поискване.
        </Explain>
      </div>
    </>
  );
}
