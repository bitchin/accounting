import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import PeriodFilter from "@/components/PeriodFilter";
import { cashFlow } from "@/lib/fin-reports";
import { getCompany, NOW } from "@/lib/queries";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
const bg = (d: string) => d.split("-").reverse().join(".");

export default async function CashFlow({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const from = sp.from || `${NOW.year}-01-01`, to = sp.to || NOW.date;
  const [r, c] = await Promise.all([cashFlow(from, to), getCompany()]);
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title="Отчет за паричните потоци" subtitle={`${c.name} · ${bg(from)} – ${bg(to)} · пряк метод`} action={<div className="flex gap-2"><ExcelLink r="cashflow" params={{ from, to }} /><PrintButton word={false} /></div>} />
      <PeriodFilter from={from} to={to} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5 md:p-6">
          <table className="w-full text-sm">
            <tbody>
              <tr className="font-semibold"><td className="py-2">Парични средства в началото</td><td className="text-right tabular-nums">{money(r.opening)}</td></tr>
              {r.groups.map((g) => (
                <GroupRows key={g.key} label={g.label} items={g.items} total={g.total} />
              ))}
              <tr className="border-t-2 border-slate-300 font-semibold"><td className="py-2">Нетно изменение на паричните средства</td><td className={cx("text-right tabular-nums", r.net < 0 && "text-rose-700")}>{money(r.net)}</td></tr>
              <tr className="font-semibold"><td className="py-2">Парични средства в края</td><td className="text-right tabular-nums">{money(r.closing)}</td></tr>
            </tbody>
          </table>
          {r.diff !== 0 && <p className="mt-3 text-xs text-amber-700">Разлика от {money(r.diff)} идва от записи само между парични сметки или с некласифицирани сметки.</p>}
        </Card>
        <Explain title="Как да го четете">
          Отчетът показва откъде са дошли и къде са отишли парите в банката и касата, а не печалбата. Основната дейност е продажби, покупки, заплати и данъци. Инвестиционната е покупка на машини и техника. Финансовата е капитал, заеми и дивиденти. Преводите между банката и касата не се броят.
        </Explain>
      </div>
    </>
  );
}

function GroupRows({ label, items, total }: { label: string; items: { key: string; label: string; amount: number }[]; total: number }) {
  return (
    <>
      <tr><td colSpan={2} className="pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</td></tr>
      {items.filter((i) => i.amount !== 0).map((i) => <tr key={i.key} className="border-b border-slate-100"><td className="py-1.5 pl-3">{i.label}</td><td className="text-right tabular-nums">{money(i.amount)}</td></tr>)}
      <tr className="font-medium"><td className="py-1.5 pl-3">Общо</td><td className="text-right tabular-nums">{money(total)}</td></tr>
    </>
  );
}
