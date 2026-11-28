import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import { EQ_COLS, equityStatement } from "@/lib/fin-reports";
import { getCompany, NOW } from "@/lib/queries";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Equity({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const y = Number((await searchParams).y) || NOW.year;
  const [r, c] = await Promise.all([equityStatement(y), getCompany()]);
  const total = (v: Record<string, number>) => EQ_COLS.reduce((s, k) => s + v[k.key], 0);
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title={`Отчет за собствения капитал ${y}`} subtitle={c.name} action={<div className="flex gap-2"><ExcelLink r="equity" params={{ y }} /><PrintButton word={false} /></div>} />
      <div className="mb-4 flex gap-2 print:hidden">{[NOW.year - 2, NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/reports/equity?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
      {!r.closed && <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100 print:hidden">Годината не е приключена. Текущият резултат е преди данък и ще се промени.</p>}
      <Card className="overflow-x-auto p-5">
        <table className="w-full whitespace-nowrap text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-4 font-medium">Показател</th>{EQ_COLS.map((k) => <th key={k.key} className="px-2 text-right font-medium">{k.label}</th>)}<th className="pl-2 text-right font-medium">Общо</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {r.rows.map((row) => (
              <tr key={row.label} className={row.strong ? "font-semibold" : ""}><td className="py-2 pr-4">{row.label}</td>{EQ_COLS.map((k) => <td key={k.key} className="px-2 text-right tabular-nums">{row.v[k.key] ? money(row.v[k.key]) : "–"}</td>)}<td className="pl-2 text-right tabular-nums">{money(total(row.v))}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="mt-6"><Explain title="Какво е собствен капитал">Това са парите на собственика във фирмата: внесеният капитал, резервите и натрупаните печалби минус загубите. Дивидентите го намаляват, печалбата го увеличава.</Explain></div>
    </>
  );
}
