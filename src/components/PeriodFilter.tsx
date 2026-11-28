import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

/** Филтър за период (от–до) като GET форма. */
export default function PeriodFilter({ from, to, extra }: { from: string; to: string; extra?: Record<string, string> }) {
  return (
    <form className="mb-5 flex flex-wrap items-end gap-3 print:hidden">
      {Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="text-sm">От<DateInput name="from" defaultValue={from} className={input + " mt-1 h-10"} /></label>
      <label className="text-sm">До<DateInput name="to" defaultValue={to} className={input + " mt-1 h-10"} /></label>
      <button className="h-10 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">Покажи</button>
    </form>
  );
}
