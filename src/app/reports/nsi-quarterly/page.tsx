import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Explain, PageHeader } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { nsiQuarter } from "@/lib/nsi-quarterly";
import { getCompany, NOW } from "@/lib/queries";
import { money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

const n1 = (x: number) => x.toFixed(1).replace(".", ",");
const h = (x: number) => String(Math.round(x));

export default async function NsiQuarterly({ searchParams }: { searchParams: Promise<{ y?: string; q?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year;
  const q = Math.min(4, Math.max(1, Number(sp.q) || Math.ceil(NOW.month / 3)));
  const [d, company] = await Promise.all([nsiQuarter(y, q), getCompany()]);
  const cols = [...d.months.map((m) => monthName(m.m - 1)), "Тримесечие"];
  const vals = [...d.months, d.total];
  const rows: [string, (r: (typeof vals)[number]) => string][] = [
    ["Наети по трудов договор към края на периода", (r) => String(r.atEnd)],
    ["Средносписъчен брой", (r) => n1(r.avg)],
    ["Отработени човекочасове (вкл. извънреден труд)", (r) => h(r.hours)],
    ["  в т.ч. извънреден труд", (r) => h(r.overtime)],
    ["Неотработени платени часове (платен отпуск)", (r) => h(r.leaveHours)],
    ["Средства за работна заплата, общо", (r) => money(r.gross)],
    ["  основна заплата за отработено време", (r) => money(r.basic)],
    ["  допълнителни възнаграждения (стаж, премии, извънреден и нощен труд)", (r) => money(r.extra)],
    ["  за неотработено време (платен отпуск)", (r) => money(r.leavePay)],
    ["Обезщетения от работодателя (болнични, първите 3 дни)", (r) => money(r.sick)],
    ["Осигуровки за сметка на работодателя", (r) => money(r.er)],
    ["Договори за управление и контрол: брой", (r) => String(r.mgmtCount)],
    ["  възнаграждения", (r) => money(r.mgmtPay)],
    ["Граждански договори: брой", (r) => String(r.civilCount)],
    ["  възнаграждения", (r) => money(r.civilPay)],
  ];
  return (
    <>
      <div className="print:hidden">
        <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Отчети</Link>
        <PageHeader title="НСИ: тримесечен отчет за заетите" subtitle="Наети лица, отработено време и средства за работна заплата" action={<PrintButton word={false} />} />
        <form className="mb-6 flex flex-wrap items-end gap-3">
          <label className="text-sm">Година<input type="number" name="y" defaultValue={y} className={input + " mt-1 w-28"} /></label>
          <label className="text-sm">Тримесечие<select name="q" defaultValue={q} className={input + " mt-1"}>{[1, 2, 3, 4].map((x) => <option key={x} value={x}>{x}-во</option>)}</select></label>
          <button className="h-12 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи</button>
        </form>
      </div>
      <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 print:p-0 print:ring-0 md:p-8">
        <div className="mb-4 border-b border-slate-200 pb-3"><p className="text-sm text-slate-500">{company.name} · ЕИК {company.eik}</p><h2 className="text-lg font-semibold">{q}-во тримесечие на {y} г.</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-2 pr-3 font-medium">Показател</th>{cols.map((c) => <th key={c} className="py-2 pl-3 text-right font-medium">{c}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(([l, f]) => <tr key={l}><td className={"py-2 pr-3 " + (l.startsWith("  ") ? "pl-4 text-slate-600" : "font-medium")}>{l.trim()}</td>{vals.map((r, i) => <td key={i} className={"pl-3 text-right tabular-nums " + (i === 3 ? "font-semibold" : "")}>{f(r)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        {d.months.some((m) => !m.approved) && <p className="mt-3 text-xs text-amber-700">Някои месеци не са одобрени: сумите са предварителни.</p>}
      </div>
      <div className="mt-6 print:hidden">
        <Explain title="Как се попълва">
          Отчетът се подава в НСИ (информационна система ИСИС) до 12-о число на месеца след тримесечието. Числата тук са от заплатите и табела. Часовете са от табела, ако е попълнен, иначе от работните дни. Средносписъчният брой е опростен: не изключва отпуска по майчинство. Проверете показателите спрямо формуляра на НСИ за годината.
        </Explain>
      </div>
    </>
  );
}
