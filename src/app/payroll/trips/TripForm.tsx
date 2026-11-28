import DateInput from "@/components/DateInput";
import { input } from "@/lib/styles";
import { saveTrip } from "@/lib/payroll-more-actions";
import { DAILY_BG, type Trip } from "@/lib/payroll-more";

const eur = (c?: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");

export default function TripForm({ t, emps, today }: { t?: Trip; emps: { id: number; name: string }[]; today: string }) {
  return (
    <form action={saveTrip} className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <label className="block text-sm">Служител<select name="employee_id" defaultValue={t?.employee_id} required className={input + " mt-1"}>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm">Заповед №<input name="order_no" defaultValue={t?.order_no} placeholder="автоматично" className={input + " mt-1"} /></label>
        <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" name="abroad" defaultChecked={t?.abroad} className="h-5 w-5" />В чужбина</label>
      </div>
      <label className="block text-sm">Място<input name="destination" required defaultValue={t?.destination} placeholder="гр. Пловдив" className={input + " mt-1"} /></label>
      <label className="block text-sm">Задача<input name="purpose" defaultValue={t?.purpose} placeholder="среща с клиент, монтаж…" className={input + " mt-1"} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm">От<DateInput name="date_from" required defaultValue={t?.date_from ?? today} className={input + " mt-1"} /></label>
        <label className="block text-sm">До<DateInput name="date_to" required defaultValue={t?.date_to ?? today} className={input + " mt-1"} /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm">Дни за дневни<input name="days" inputMode="decimal" defaultValue={t ? String(t.days).replace(".", ",") : ""} placeholder="по датите" className={input + " mt-1"} /></label>
        <label className="block text-sm">Дневни на ден, €<input name="daily_rate" inputMode="decimal" defaultValue={eur(t?.daily_rate ?? DAILY_BG)} className={input + " mt-1"} /></label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="block text-sm">Квартирни, €<input name="lodging" inputMode="decimal" defaultValue={eur(t?.lodging)} className={input + " mt-1"} /></label>
        <label className="block text-sm">Пътни, €<input name="travel" inputMode="decimal" defaultValue={eur(t?.travel)} className={input + " mt-1"} /></label>
        <label className="block text-sm">Други, €<input name="other" inputMode="decimal" defaultValue={eur(t?.other)} className={input + " mt-1"} /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm">Аванс, €<input name="advance" inputMode="decimal" defaultValue={eur(t?.advance)} className={input + " mt-1"} /></label>
        <label className="block text-sm">Плащане<select name="money_account" defaultValue={t?.money_account ?? "501"} className={input + " mt-1"}><option value="501">В брой (каса)</option><option value="503">По банка</option></select></label>
      </div>
      <p className="text-xs text-slate-500">Дневни в страната: 20,45 € на ден (40 лв. по Наредбата). В чужбина въведете ставката за държавата от приложението към Наредбата за командировките в чужбина. Дневните до нормата не се облагат.</p>
      <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Запиши</button>
    </form>
  );
}
