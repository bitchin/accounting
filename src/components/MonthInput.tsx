"use client";
import { useEffect, useRef, useState } from "react";
import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react";

// Избор на месец на български. Формата получава ГГГГ-ММ в скрито поле със същото име.
const MONTHS = ["Януари", "Февруари", "Март", "Април", "Май", "Юни", "Юли", "Август", "Септември", "Октомври", "Ноември", "Декември"];
type Props = { name?: string; defaultValue?: string; max?: string; min?: string; className?: string; "aria-label"?: string; required?: boolean };

export default function MonthInput(p: Props) {
  const [value, setValue] = useState(p.defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const now = new Date();
  const [year, setYear] = useState(value ? +value.slice(0, 4) : now.getFullYear());
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const label = value ? `${MONTHS[+value.slice(5, 7) - 1]} ${value.slice(0, 4)}` : "Изберете месец";
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return (
    <div ref={box} className="relative">
      {p.name && <input type="hidden" name={p.name} value={value} />}
      <button type="button" aria-label={p["aria-label"]} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={(p.className ?? "") + " flex items-center justify-between gap-2 text-left focus-within:ring-2 focus-within:ring-emerald-500 " + (value ? "" : "text-slate-400")}>
        <span className="truncate">{label}</span><CalendarRange size={18} className="shrink-0 text-slate-400" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-72 rounded-2xl bg-white p-3 shadow-xl ring-1 ring-slate-200">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Предишна година" onClick={() => setYear(year - 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-slate-100"><ChevronLeft size={18} /></button>
            <span className="font-semibold tabular-nums">{year}</span>
            <button type="button" aria-label="Следваща година" onClick={() => setYear(year + 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-slate-100"><ChevronRight size={18} /></button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MONTHS.map((m, i) => {
              const v = `${year}-${String(i + 1).padStart(2, "0")}`;
              const dis = (p.max && v > p.max) || (p.min && v < p.min);
              return (
                <button key={m} type="button" disabled={!!dis} onClick={() => { setValue(v); setOpen(false); }}
                  className={"h-10 rounded-lg text-sm transition " + (v === value ? "bg-emerald-600 font-semibold text-white" : v === cur ? "font-semibold text-emerald-700 ring-1 ring-emerald-500" : "hover:bg-emerald-50") + (dis ? " cursor-not-allowed opacity-30" : "")}>
                  {m.slice(0, 3)}
                </button>
              );
            })}
          </div>
          {!p.required && value && <button type="button" onClick={() => { setValue(""); setOpen(false); }} className="mt-2 w-full rounded-lg py-1.5 text-sm text-slate-500 hover:bg-slate-100">Изчисти</button>}
        </div>
      )}
    </div>
  );
}
