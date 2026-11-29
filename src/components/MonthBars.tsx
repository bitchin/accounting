import { money, monthName } from "@/lib/format";

/** Приходи и разходи по месеци за година (12 стълба). Данните са в центове; приходите са зелено, разходите – кехлибарено. */
export default function MonthBars({ year, months }: { year: number; months: { ym: string; income: number; expense: number }[] }) {
  const data = Array.from({ length: 12 }, (_, i) => {
    const ym = `${year}-${String(i + 1).padStart(2, "0")}`;
    const f = months.find((m) => m.ym === ym);
    return { m: i, income: f?.income ?? 0, expense: f?.expense ?? 0 };
  });
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  return (
    <div>
      <div className="flex items-end gap-1.5 sm:gap-3" style={{ height: 160 }} role="img" aria-label={`Приходи и разходи по месеци за ${year}`}>
        {data.map((d) => (
          <div key={d.m} className="flex h-full flex-1 flex-col items-center gap-1.5">
            <div className="flex w-full flex-1 items-end justify-center gap-0.5">
              <div title={`${monthName(d.m)}: приходи ${money(d.income)}`} className="w-1/2 rounded-t bg-gradient-to-t from-emerald-600 to-emerald-400" style={{ height: `${(d.income / max) * 100}%`, minHeight: d.income ? 2 : 0 }} />
              <div title={`${monthName(d.m)}: разходи ${money(d.expense)}`} className="w-1/2 rounded-t bg-gradient-to-t from-amber-400 to-amber-200" style={{ height: `${(d.expense / max) * 100}%`, minHeight: d.expense ? 2 : 0 }} />
            </div>
            <span className="text-[10px] font-medium text-slate-500 sm:text-xs">{monthName(d.m).slice(0, 3)}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Приходи</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-amber-300" />Разходи</span><span>без ДДС</span></div>
    </div>
  );
}
