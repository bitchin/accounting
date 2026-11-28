import Link from "next/link";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import { BarChart3, ChevronRight, Coins, FileText, Landmark, PieChart, Target, Users, type LucideIcon } from "lucide-react";
import { byAccountForMonth, profitByMonth, NOW } from "@/lib/queries";
import { money, monthName } from "@/lib/format";

export const dynamic = "force-dynamic";

const REPORTS: [string, string, string, LucideIcon, string][] = [
  ["/reports/cashflow", "Паричен поток", "Откъде идват и къде отиват парите", Coins, "bg-emerald-50 text-emerald-700"],
  ["/reports/equity", "Собствен капитал", "Капитал, резерви, печалби и дивиденти", Landmark, "bg-sky-50 text-sky-700"],
  ["/reports/cost-centers", "Обекти и проекти", "Печалба по обект, магазин или проект", PieChart, "bg-amber-50 text-amber-700"],
  ["/reports/budget", "Бюджет", "План, изпълнение и прогноза до края на годината", Target, "bg-rose-50 text-rose-700"],
  ["/reports/nsi", "Данни за НСИ", "Числата за годишния отчет за предприятията", BarChart3, "bg-indigo-50 text-indigo-700"],
  ["/reports/nsi-quarterly", "НСИ: тримесечен отчет за заетите", "Наети лица, отработено време и средства за работна заплата", Users, "bg-violet-50 text-violet-700"],
  ["/reports/art73", "Справка по чл. 73 ЗДДФЛ", "Доходи на физически лица, до 28 февруари", FileText, "bg-orange-50 text-orange-700"],
];

export default async function Reports() {
  const months = await profitByMonth();
  const ym = `${NOW.year}-${String(NOW.month).padStart(2, "0")}`;
  const detail = await byAccountForMonth(ym);
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const cur = months.find((m) => m.ym === ym) ?? { income: 0, expense: 0 };
  const profit = cur.income - cur.expense;
  return (
    <>
      <PageHeader title="Приходи и разходи" subtitle="Печелите ли и от какво" />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile tone="emerald" label={`Приходи, ${monthName(NOW.month - 1).toLowerCase()}`} value={money(cur.income)} hint="без ДДС" />
        <StatTile tone="amber" label="Разходи" value={money(cur.expense)} hint="без ДДС" />
        <StatTile tone={profit < 0 ? "rose" : "indigo"} label={profit < 0 ? "Загуба" : "Печалба"} value={money(profit)} hint="за месеца" />
      </div>
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map(([href, title, text, Icon, tone]) => (
          <Link key={href} href={href} className="group flex items-start gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-indigo-200">
            <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", tone)}><Icon size={19} /></span>
            <span className="min-w-0 flex-1"><b className="block text-sm">{title}</b><span className="text-sm text-slate-500">{text}</span></span>
            <ChevronRight size={18} className="mt-0.5 shrink-0 text-slate-300 transition group-hover:text-indigo-500" />
          </Link>
        ))}
      </div>
      <Card className="mb-6 p-5 md:p-6">
        <p className="text-sm text-slate-600">Печалба за {monthName(NOW.month - 1)}</p>
        <p className={cx("mt-1 text-3xl font-semibold tabular-nums", profit < 0 && "text-rose-600")}>{money(profit)}</p>
        <p className="mt-1 text-sm text-slate-500">{money(cur.income)} приходи − {money(cur.expense)} разходи, без ДДС</p>

        <div className="mt-6 flex items-end gap-4 md:gap-8" style={{ height: 180 }}>
          {months.map((m) => (
            <div key={m.ym} className="flex flex-1 flex-col items-center gap-2">
              <div className="flex w-full max-w-28 flex-1 items-end justify-center gap-1.5">
                <div title={money(m.income)} className="w-1/2 rounded-t-md bg-gradient-to-t from-emerald-600 to-emerald-400" style={{ height: `${(m.income / max) * 100}%` }} />
                <div title={money(m.expense)} className="w-1/2 rounded-t-md bg-gradient-to-t from-amber-400 to-amber-200" style={{ height: `${(m.expense / max) * 100}%` }} />
              </div>
              <span className="text-xs font-medium text-slate-500">{monthName(Number(m.ym.slice(5)) - 1).slice(0, 3)}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Приходи</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-amber-300" />Разходи</span></div>
      </Card>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <Card className="p-5">
          <p className="mb-3 font-semibold">Откъде идва и къде отива ({monthName(NOW.month - 1)})</p>
          {(["I", "X"] as const).map((t) => (
            <div key={t} className="mb-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t === "I" ? "Приходи" : "Разходи"}</p>
              {detail.filter((d) => d.type === t).map((d) => (
                <div key={d.code} className="flex justify-between border-b border-slate-100 py-2 text-sm"><span>{d.name}</span><span className="tabular-nums font-medium">{money(d.amount)}</span></div>
              ))}
            </div>
          ))}
        </Card>
        <Explain title="Как да го четете">
          Приход е, когато издадете фактура, дори клиентът още да не е платил. Разход е, когато получите фактура или начислите заплати. Затова печалбата не е същото като парите в банката.
        </Explain>
      </div>
    </>
  );
}
