import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import { nsiData } from "@/lib/fin-reports";
import { getCompany, NOW } from "@/lib/queries";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Nsi({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const y = Number((await searchParams).y) || NOW.year - 1;
  const [d, c] = await Promise.all([nsiData(y), getCompany()]);
  const Row = ({ label, v, strong }: { label: string; v: string; strong?: boolean }) => <tr className={strong ? "font-semibold" : ""}><td className="py-1.5 pr-3">{label}</td><td className="text-right tabular-nums">{v}</td></tr>;
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title={`Данни за НСИ ${y}`} subtitle={`${c.name}, ЕИК ${c.eik} · за годишния „Отчет за предприятията“`} action={<div className="flex gap-2"><ExcelLink r="nsi" params={{ y }} /><PrintButton word={false} /></div>} />
      <div className="mb-4 flex gap-2 print:hidden">{[NOW.year - 2, NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/reports/nsi?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="p-5"><h2 className="mb-2 font-semibold">Приходи</h2><table className="w-full text-sm"><tbody className="divide-y divide-slate-100">{d.revenue.map((r) => <Row key={r.label} label={r.label} v={money(r.v)} />)}<Row label="Общо приходи" v={money(d.totalRevenue)} strong /></tbody></table></Card>
        <Card className="p-5"><h2 className="mb-2 font-semibold">Разходи по икономически елементи</h2><table className="w-full text-sm"><tbody className="divide-y divide-slate-100">{d.expenses.map((r) => <Row key={r.label} label={r.label} v={money(r.v)} />)}<Row label="Общо разходи" v={money(d.totalExpenses)} strong /></tbody></table></Card>
        <Card className="p-5"><h2 className="mb-2 font-semibold">Персонал</h2><table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
          <Row label="Средносписъчен брой на наетите" v={String(d.avgEmployees).replace(".", ",")} />
          <Row label="Наети към 31.12" v={String(d.endEmployees)} />
          <Row label="Начислени заплати" v={money(d.salaries)} />
          <Row label="Осигуровки за сметка на работодателя" v={money(d.social)} />
          <Row label="Възнаграждения по граждански договори" v={money(d.civil)} />
        </tbody></table></Card>
        <Card className="p-5"><h2 className="mb-2 font-semibold">Активи и запаси</h2><table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
          <Row label="Придобити дълготрайни активи (отчетна стойност)" v={money(d.assetsAcquired)} />
          <Row label="Отписани дълготрайни активи" v={money(d.assetsDisposed)} />
          <Row label="Запаси към 31.12 (сметки 30x)" v={money(d.stockEnd)} />
        </tbody></table></Card>
      </div>
      <div className="mt-6"><Explain title="Какво е това">НСИ иска всяка година отчет за дейността до 31 март (онлайн в ИСИС на НСИ). Тук са събрани числата, които се попълват най-често. Прехвърлете ги в съответните редове на формуляра и ги сверете с годишния финансов отчет.</Explain></div>
    </>
  );
}
