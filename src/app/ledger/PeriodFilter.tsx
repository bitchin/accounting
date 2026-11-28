import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

/** Филтър по период (обикновена форма с GET, без JavaScript). */
export default function PeriodFilter({ from, to, hidden = {}, children }: { from: string; to: string; hidden?: Record<string, string>; children?: React.ReactNode }) {
  const y = to.slice(0, 4);
  return (
    <form className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="text-sm">От<DateInput name="from" defaultValue={from} className={input + " mt-1 h-11 w-40"} /></label>
      <label className="text-sm">До<DateInput name="to" defaultValue={to} className={input + " mt-1 h-11 w-40"} /></label>
      {children}
      <button className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800">Покажи</button>
      <span className="text-xs text-slate-500">Бързо: <a className="underline" href={`?${new URLSearchParams({ ...hidden, from: `${y}-01-01`, to: `${y}-12-31` })}`}>цялата {y} г.</a></span>
    </form>
  );
}
