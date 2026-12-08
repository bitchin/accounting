"use client";
import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";

/** Бутон за изтриване с потвърждение на място (без изскачащи прозорци). */
export default function ConfirmDelete({ action, fields, label = "Изтрий", warning, small, confirm = "Да, изтрий", icon }: {
  action: (fd: FormData) => Promise<void>; fields: Record<string, string | number>; label?: string; warning?: string; small?: boolean; confirm?: string; icon?: ReactNode;
}) {
  const [ask, setAsk] = useState(false);
  if (!ask) return (
    <button type="button" onClick={() => setAsk(true)} className={small ? "rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" : "inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"} aria-label={label}>
      {icon ?? <Trash2 size={small ? 16 : 18} />}{!small && label}
    </button>
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-2 ring-1 ring-rose-100">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <span className="px-1 text-sm text-rose-900">{warning ?? "Сигурни ли сте?"}</span>
      <button className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white hover:bg-rose-700">{confirm}</button>
      <button type="button" onClick={() => setAsk(false)} className="h-9 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-white">Отказ</button>
    </form>
  );
}
