"use client";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { holidays } from "@/lib/payroll";

// Календар на български: дд.мм.гггг, седмицата от понеделник, празниците и почивните дни се виждат.
// Формата получава ISO дата (ГГГГ-ММ-ДД) в скрито поле със същото име, затова сървърните действия не се променят.

export type DateVariant = "auto" | "classic" | "quick" | "sheet";
type Props = {
  name?: string; defaultValue?: string; value?: string; onChange?: (e: { target: { value: string } }) => void;
  required?: boolean; className?: string; min?: string; max?: string; id?: string; disabled?: boolean;
  "aria-label"?: string; placeholder?: string; variant?: DateVariant; defaultOpen?: boolean; wrapClassName?: string;
};

const MONTHS = ["Януари", "Февруари", "Март", "Април", "Май", "Юни", "Юли", "Август", "Септември", "Октомври", "Ноември", "Декември"];
const DOW = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => { const t = new Date(); return isoOf(t.getFullYear(), t.getMonth(), t.getDate()); };
const show = (iso: string) => (iso ? iso.split("-").reverse().join(".") : "");
const addDays = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthEnd = (y: number, m: number) => isoOf(y, m, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());

/** Разбира 27.11.2026, 27/11/26, 27-11, 2711, 27112026 и ISO. */
export function parseBgDate(s: string, ref = todayIso()): string | null {
  const t = s.trim();
  if (!t) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  let d: number, m: number, y: number;
  const parts = t.split(/[.\/\-\s,]+/).filter(Boolean);
  if (parts.length >= 2) { d = +parts[0]; m = +parts[1]; y = parts[2] ? +parts[2] : +ref.slice(0, 4); }
  else if (/^\d{4}$/.test(t)) { d = +t.slice(0, 2); m = +t.slice(2, 4); y = +ref.slice(0, 4); }
  else if (/^\d{6}$/.test(t)) { d = +t.slice(0, 2); m = +t.slice(2, 4); y = 2000 + +t.slice(4); }
  else if (/^\d{8}$/.test(t)) { d = +t.slice(0, 2); m = +t.slice(2, 4); y = +t.slice(4); }
  else return null;
  if (y < 100) y += 2000;
  if (!(y >= 1900 && y <= 2100)) return null; // напр. залепен текст „26.11.202628“ иначе чупи календара
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (!(m >= 1 && m <= 12 && d >= 1) || dt.getUTCMonth() !== m - 1) return null;
  return isoOf(y, m - 1, d);
}

export default function DateInput(p: Props) {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px), (pointer: coarse)");
    const on = () => setMobile(mq.matches); on();
    mq.addEventListener("change", on); return () => mq.removeEventListener("change", on);
  }, []);
  const want = p.variant ?? "classic";
  const variant: Exclude<DateVariant, "auto"> = want === "auto" ? (mobile ? "sheet" : "quick") : want;
  const [right, setRight] = useState(false);
  const controlled = p.value !== undefined;
  const [inner, setInner] = useState(p.defaultValue ?? "");
  const value = controlled ? p.value! : inner;
  const [text, setText] = useState(show(value));
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(!!p.defaultOpen);
  const base = value || todayIso();
  const [view, setView] = useState({ y: +base.slice(0, 4), m: +base.slice(5, 7) - 1 });
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const uid = useId();

  useEffect(() => { setText(show(value)); setBad(false); }, [value]);
  useEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setRight(r.left + (variant === "quick" ? 512 : 320) > window.innerWidth - 8 && r.right > 320);
    const t = setTimeout(() => pop.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [open, variant]);
  useEffect(() => {
    if (!open || p.defaultOpen) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, p.defaultOpen]);

  const set = (iso: string, keepOpen = false) => {
    if (iso && ((p.min && iso < p.min) || (p.max && iso > p.max))) return;
    if (!controlled) setInner(iso);
    p.onChange?.({ target: { value: iso } });
    setText(show(iso)); setBad(false);
    if (iso) setView({ y: +iso.slice(0, 4), m: +iso.slice(5, 7) - 1 });
    if (!keepOpen) setOpen(!!p.defaultOpen);
  };
  const commitText = () => {
    const iso = parseBgDate(text);
    if (iso === null) { setBad(true); return; }
    if (iso !== value) set(iso, open);
  };
  const shift = (n: number) => setView((v) => { const d = new Date(Date.UTC(v.y, v.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });

  const today = todayIso();
  const hol = holidays(view.y);
  const first = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysIn }, (_, i) => isoOf(view.y, view.m, i + 1))];
  while (cells.length % 7) cells.push(null);
  const ty = +today.slice(0, 4), tm = +today.slice(5, 7) - 1;
  const quick: [string, string][] = [
    ["Днес", today], ["Вчера", addDays(today, -1)], ["Начало на месеца", isoOf(ty, tm, 1)], ["Край на месеца", monthEnd(ty, tm)],
    ["Миналият месец (край)", addDays(isoOf(ty, tm, 1), -1)], ["След 14 дни", addDays(value || today, 14)], ["След 30 дни", addDays(value || today, 30)],
  ];
  const big = variant === "sheet";

  const calendar = (
    <div className={big ? "p-4" : "p-3"}>
      <div className="mb-2 flex items-center gap-1">
        <button tabIndex={-1} type="button" aria-label="Предишен месец" onClick={() => shift(-1)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronLeft size={18} /></button>
        <div className="flex flex-1 items-center justify-center gap-1">
          <select tabIndex={-1} aria-label="Месец" value={view.m} onChange={(e) => setView((v) => ({ ...v, m: +e.target.value }))} className="h-9 cursor-pointer rounded-lg bg-transparent px-1 text-sm font-semibold hover:bg-slate-100">
            {MONTHS.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
          <select tabIndex={-1} aria-label="Година" value={view.y} onChange={(e) => setView((v) => ({ ...v, y: +e.target.value }))} className="h-9 cursor-pointer rounded-lg bg-transparent px-1 text-sm font-semibold hover:bg-slate-100">
            {Array.from({ length: 16 }, (_, i) => ty - 10 + i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <button tabIndex={-1} type="button" aria-label="Следващ месец" onClick={() => shift(1)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronRight size={18} /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        {DOW.map((d, i) => <span key={d} className={"py-1 " + (i > 4 ? "text-rose-400" : "")}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((c, i) => {
          if (!c) return <span key={i} />;
          const dow = i % 7, h = hol.get(c), off = dow > 4 || !!h, sel = c === value, now = c === today;
          const dis = (p.min && c < p.min) || (p.max && c > p.max);
          return (
            <button key={c} tabIndex={-1} type="button" disabled={!!dis} title={h} onClick={() => set(c)}
              className={[
                "relative grid place-items-center rounded-lg text-sm tabular-nums transition", big ? "h-11" : "h-9",
                sel ? "bg-emerald-600 font-semibold text-white shadow-sm" : now ? "font-semibold text-emerald-700 ring-1 ring-emerald-500" : off ? "text-rose-500 hover:bg-rose-50" : "text-slate-800 hover:bg-emerald-50",
                dis ? "cursor-not-allowed opacity-30" : "",
              ].join(" ")}>
              {+c.slice(8)}
              {h && !sel && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-rose-400" />}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-sm">
        <button tabIndex={-1} type="button" onClick={() => set(today)} className="rounded-lg px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-50">Днес</button>
        <span className="flex items-center gap-1 text-xs text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-rose-400" />празник</span>
        {!p.required && <button tabIndex={-1} type="button" onClick={() => set("")} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">Изчисти</button>}
      </div>
    </div>
  );

  const panel = variant === "quick" ? (
    <div className="flex flex-col sm:flex-row">
      <div className="flex gap-1 overflow-x-auto border-b border-slate-100 p-2 sm:w-48 sm:flex-col sm:border-b-0 sm:border-r">
        {quick.map(([l, d]) => (
          <button key={l} tabIndex={-1} type="button" onClick={() => set(d)} className={"whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm " + (d === value ? "bg-emerald-50 font-semibold text-emerald-800" : "text-slate-700 hover:bg-slate-50")}>
            {l}<span className="ml-2 text-xs text-slate-400 sm:block sm:ml-0">{show(d)}</span>
          </button>
        ))}
      </div>
      <div className="w-[19rem]">{calendar}</div>
    </div>
  ) : <div className={big ? "" : "w-[19rem]"}>{calendar}</div>;

  return (
    <div ref={box} className={"relative " + (p.wrapClassName ?? "")}
      onBlur={(e) => { if (!p.defaultOpen && variant !== "sheet" && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      {p.name && <input type="hidden" name={p.name} value={value} />}
      <div className={(p.className ?? "") + " flex items-center !p-0 focus-within:ring-2 focus-within:ring-emerald-500 " + (bad ? "!ring-2 !ring-rose-400" : "")}>
        <input id={p.id ?? uid} type="text" inputMode="decimal" autoComplete="off" readOnly={variant === "sheet"} disabled={p.disabled} required={p.required}
          aria-label={p["aria-label"]} placeholder={p.placeholder ?? "дд.мм.гггг"} value={text}
          onChange={(e) => { setText(e.target.value); setBad(false); }} onBlur={commitText}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitText(); } if (e.key === "ArrowDown") setOpen(true); if (e.key === "Escape") setOpen(false); }}
          onFocus={() => variant !== "sheet" && setOpen(true)} onClick={() => variant === "sheet" && setOpen(true)}
          className="h-full min-w-0 flex-1 bg-transparent pl-3 pr-1 tabular-nums outline-none" />
        <button type="button" tabIndex={-1} aria-label="Отвори календара" disabled={p.disabled} onClick={() => setOpen((o) => !o)} className="grid h-full w-9 shrink-0 place-items-center pr-1 text-slate-400 hover:text-emerald-700">
          <CalendarDays size={18} />
        </button>
      </div>
      {bad && <p className="mt-1 text-xs text-rose-600">Въведете дата като 27.11.2026</p>}
      {open && (variant === "sheet" ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/30 sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget && !p.defaultOpen) setOpen(false); }}>
          <div className="w-full max-w-sm rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between px-4 pt-4">
              <p className="font-semibold">{p["aria-label"] ?? "Изберете дата"}</p>
              <button type="button" aria-label="Затвори" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100"><X size={18} /></button>
            </div>
            {value && <p className="px-4 text-2xl font-semibold tabular-nums text-emerald-700">{show(value)}</p>}
            {panel}
          </div>
        </div>
      ) : (
        <div ref={pop} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("select")) e.preventDefault(); }} className={(right ? "right-0" : "left-0") + " absolute top-full z-50 mt-1 scroll-mb-24 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200"}>{panel}</div>
      ))}
    </div>
  );
}
