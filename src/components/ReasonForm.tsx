"use client";
import { useState } from "react";
import { Ban, RotateCcw } from "lucide-react";

/** Действие, което иска причина (анулиране, отваряне на приключен месец). Потвърждава се на място. */
export default function ReasonForm({ action, fields, label, title, text, placeholder, confirm, icon = "ban", open: initial = false, id }: {
  action: (fd: FormData) => Promise<void>; fields: Record<string, string | number>; label: string; title: string; text: string;
  placeholder?: string; confirm: string; icon?: "ban" | "undo"; open?: boolean; id?: string;
}) {
  const [open, setOpen] = useState(initial);
  const Icon = icon === "undo" ? RotateCcw : Ban;
  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} className="inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"><Icon size={18} />{label}</button>
  );
  return (
    <form id={id} action={action} className="w-full rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-100 sm:max-w-xl">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <p className="font-semibold text-rose-950">{title}</p>
      <p className="mt-1 text-sm text-rose-900">{text}</p>
      <label className="mt-3 block text-sm font-medium text-rose-950" htmlFor={`${id ?? "r"}-reason`}>Причина</label>
      <input id={`${id ?? "r"}-reason`} name="reason" required autoFocus placeholder={placeholder} className="mt-1 h-11 w-full rounded-xl border-0 bg-white px-3 text-sm ring-1 ring-rose-200 focus:ring-2 focus:ring-rose-400" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="h-10 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700">{confirm}</button>
        <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-white">Отказ</button>
      </div>
    </form>
  );
}
