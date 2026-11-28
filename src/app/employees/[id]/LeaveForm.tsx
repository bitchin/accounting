"use client";
import { useState } from "react";
import { addLeave } from "@/lib/actions";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const SICK_REASONS = ["общо заболяване", "трудова злополука", "професионална болест", "гледане на болен член от семейството", "бременност и раждане", "карантина"];

export default function LeaveForm({ employeeId, today }: { employeeId: number; today: string }) {
  const [kind, setKind] = useState("paid");
  return (
    <form action={addLeave} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
      <input type="hidden" name="employee_id" value={employeeId} />
      <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input + " sm:col-span-2"}>
        <option value="paid">Платен отпуск</option><option value="sick">Болничен</option><option value="unpaid">Неплатен отпуск</option>
      </select>
      <label className="text-sm">От<DateInput name="from" required defaultValue={today} className={input + " mt-1"} /></label>
      <label className="text-sm">До<DateInput name="to" required defaultValue={today} className={input + " mt-1"} /></label>
      {kind === "sick" && <>
        <label className="text-sm">№ на болничния лист<input name="sheet_no" placeholder="напр. Е20261234567" className={input + " mt-1"} /></label>
        <label className="text-sm">Причина<select name="sick_reason" className={input + " mt-1"}>{SICK_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <p className="text-xs text-slate-500 sm:col-span-2">Първите 3 работни дни плаща фирмата (70%), останалите плаща НОИ директно на служителя. Данните за болничния се подават в НОИ до 10-о число на следващия месец.</p>
      </>}
      <input name="note" placeholder="Бележка (по желание)" className={input + " sm:col-span-2"} />
      <button className="h-11 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-2">Добави</button>
    </form>
  );
}
