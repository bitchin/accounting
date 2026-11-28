import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import { budgetReport } from "@/lib/fin-reports";
import { budgetFromLastYear, saveBudget } from "@/lib/report-actions";
import { NOW } from "@/lib/queries";
import { money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";
const eur = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");

export default async function Budget({ searchParams }: { searchParams: Promise<{ y?: string; edit?: string; all?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year;
  const { lines, elapsed } = await budgetReport(y, NOW);
  const shown = sp.edit && sp.all ? lines : lines.filter((l) => l.used);
  const sum = (inc: boolean, k: "planYtd" | "factYtd" | "planYear" | "forecast") => lines.filter((l) => l.income === inc).reduce((s, l) => s + l[k], 0);
  const result = (k: "planYtd" | "factYtd" | "planYear" | "forecast") => sum(true, k) - sum(false, k);
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title={`Бюджет ${y}`} subtitle={`План и изпълнение${elapsed ? ` до ${monthName(elapsed - 1).toLowerCase()}` : ""}, прогноза до края на годината`} action={<div className="flex gap-2"><ExcelLink r="budget" params={{ y }} /><PrintButton word={false} /></div>} />
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        {[NOW.year - 1, NOW.year, NOW.year + 1].map((x) => <Link key={x} href={`/reports/budget?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}
        <Link href={sp.edit ? `/reports/budget?y=${y}` : `/reports/budget?y=${y}&edit=1`} className="ml-auto rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-emerald-700 ring-1 ring-slate-200">{sp.edit ? "Към отчета" : "Въведи плана"}</Link>
      </div>
      <Notice err={sp.err} ok={sp.saved && "Бюджетът е записан."} />

      {sp.edit ? (
        <>
          <Card className="mb-4 p-5">
            <form action={budgetFromLastYear} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="year" value={y} />
              <p className="w-full text-sm text-slate-600">Бързо начало: попълнете плана от фактическите суми за {y - 1}.</p>
              <label className="text-sm">Промяна, %<input name="pct" defaultValue="0" inputMode="decimal" className={input + " mt-1 h-10 w-28"} /></label>
              <button className="h-10 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Попълни от {y - 1}</button>
            </form>
          </Card>
          <form action={saveBudget}>
            <input type="hidden" name="year" value={y} />
            <Card className="overflow-x-auto p-4">
              <table className="whitespace-nowrap text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="sticky left-0 bg-white py-2 pr-3 font-medium">Сметка</th>{Array.from({ length: 12 }, (_, i) => <th key={i} className="px-1 font-medium">{monthName(i).slice(0, 3)}</th>)}</tr></thead>
                <tbody>
                  {shown.map((l) => (
                    <tr key={l.code}>
                      <td className="sticky left-0 bg-white py-1 pr-3"><span className={l.income ? "text-emerald-700" : ""}>{l.code}</span> <span className="text-slate-600">{l.name.slice(0, 32)}</span></td>
                      {l.plan.map((v, i) => <td key={i} className="px-0.5"><input name={`b_${l.code}_${i + 1}`} defaultValue={eur(v)} inputMode="decimal" aria-label={`${l.code} ${monthName(i)}`} className="h-9 w-24 rounded-lg border-0 bg-white px-2 text-right ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500" /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази бюджета</button>
              {!sp.all && <Link href={`/reports/budget?y=${y}&edit=1&all=1`} className="text-sm font-medium text-slate-600 underline">Покажи всички сметки</Link>}
            </div>
          </form>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px] [&>*]:min-w-0">
          <Card className="overflow-x-auto p-5">
            <table className="w-full whitespace-nowrap text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3 font-medium">Сметка</th><th className="text-right font-medium">План досега</th><th className="text-right font-medium">Факт досега</th><th className="text-right font-medium">Разлика</th><th className="text-right font-medium">План година</th><th className="text-right font-medium">Прогноза</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {[true, false].map((inc) => (
                  <Rows key={String(inc)} title={inc ? "Приходи" : "Разходи"} lines={shown.filter((l) => l.income === inc)} income={inc} />
                ))}
                <tr className="border-t-2 border-slate-300 font-semibold"><td className="py-2">Резултат</td><td className="text-right tabular-nums">{money(result("planYtd"))}</td><td className="text-right tabular-nums">{money(result("factYtd"))}</td><td className={cx("text-right tabular-nums", result("factYtd") - result("planYtd") < 0 && "text-rose-700")}>{money(result("factYtd") - result("planYtd"))}</td><td className="text-right tabular-nums">{money(result("planYear"))}</td><td className="text-right tabular-nums">{money(result("forecast"))}</td></tr>
              </tbody>
            </table>
            {!lines.some((l) => l.planYear) && <p className="mt-3 text-sm text-slate-500">Още няма въведен план. Натиснете „Въведи плана“.</p>}
          </Card>
          <Explain title="Как се чете">Разликата е зелена, когато сте по-добре от плана: повече приходи или по-малко разходи. Прогнозата е фактът досега плюс плана за оставащите месеци, коригиран с колко сте изпълнили досега.</Explain>
        </div>
      )}
    </>
  );
}

function Rows({ title, lines, income }: { title: string; lines: { code: string; name: string; planYtd: number; factYtd: number; planYear: number; forecast: number }[]; income: boolean }) {
  if (!lines.length) return null;
  return (
    <>
      <tr><td colSpan={6} className="pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</td></tr>
      {lines.map((l) => {
        const d = l.factYtd - l.planYtd, good = income ? d >= 0 : d <= 0;
        return <tr key={l.code}><td className="py-1.5 pr-3">{l.code} {l.name}</td><td className="text-right tabular-nums">{money(l.planYtd)}</td><td className="text-right tabular-nums">{money(l.factYtd)}</td><td className={cx("text-right tabular-nums", d !== 0 && (good ? "text-emerald-700" : "text-rose-700"))}>{money(d)}</td><td className="text-right tabular-nums">{money(l.planYear)}</td><td className="text-right tabular-nums">{money(l.forecast)}</td></tr>;
      })}
    </>
  );
}
