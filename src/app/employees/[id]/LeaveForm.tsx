"use client";
import { useState } from "react";
import { addLeave } from "@/lib/actions";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

import { CHILD_REASONS, LEAVE_KINDS, SICK_REASONS, type LeaveKind } from "@/lib/payroll";

const OTHER_PAID = ["сключване на граждански брак (чл. 157, ал. 1, т. 1)", "кръводаряване (чл. 157, ал. 1, т. 2)", "смърт на близък (чл. 157, ал. 1, т. 3)", "явяване в съд (чл. 157, ал. 1, т. 4)", "учебен отпуск (чл. 169)", "друг (чл. 157)"];

export default function LeaveForm({ employeeId, today }: { employeeId: number; today: string }) {
  const [kind, setKind] = useState("paid");
  return (
    <form action={addLeave} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
      <input type="hidden" name="employee_id" value={employeeId} />
      <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input + " sm:col-span-2"}>
        {(Object.keys(LEAVE_KINDS) as LeaveKind[]).map((k) => <option key={k} value={k}>{LEAVE_KINDS[k].label}</option>)}
      </select>
      <p className="-mt-1 text-xs text-slate-500 sm:col-span-2">{LEAVE_KINDS[kind as LeaveKind]?.payer}</p>
      <label className="text-sm">От<DateInput name="from" required defaultValue={today} className={input + " mt-1"} /></label>
      <label className="text-sm">До<DateInput name="to" required defaultValue={today} className={input + " mt-1"} /></label>
      {kind === "sick" && <>
        <label className="text-sm">№ на болничния лист<input name="sheet_no" placeholder="напр. Е20261234567" className={input + " mt-1"} /></label>
        <label className="text-sm">Дата на издаване на болничния<DateInput name="sheet_issued_on" className={input + " mt-1"} /></label>
        <label className="text-sm">Причина<select name="sick_reason" className={input + " mt-1"}>{SICK_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <p className="text-xs text-slate-500 sm:col-span-2">Данните за болничния се подават в НОИ (Приложение 9) до 10-о число на следващия месец.</p>
      </>}
      {kind === "child" && <label className="text-sm sm:col-span-2">Основание<select name="reason" className={input + " mt-1"}>{CHILD_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>}
      {kind === "other_paid" && <label className="text-sm sm:col-span-2">Основание<select name="reason" className={input + " mt-1"}>{OTHER_PAID.map((r) => <option key={r}>{r}</option>)}</select></label>}
      <input name="note" placeholder="Бележка (по желание)" className={input + " sm:col-span-2"} />
      <button className="h-11 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-2">Добави</button>
    </form>
  );
}
