"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Banknote, Copy, Download, Eye, FileMinus2, FilePlus2, FileText, MoreHorizontal, Package, Pencil, Printer, Send, Trash2, UserMinus, Wallet,
  FileDown, CalendarDays, Stethoscope, Mail, Paperclip, Lock, RotateCcw, Check, type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  pay: Banknote, copy: Copy, download: Download, view: Eye, credit: FileMinus2, debit: FilePlus2, doc: FileText, stock: Package, edit: Pencil,
  print: Printer, send: Send, delete: Trash2, end: UserMinus, wallet: Wallet, leave: CalendarDays, sick: Stethoscope, mail: Mail, attach: Paperclip,
  lock: Lock, undo: RotateCcw, ok: Check, pdf: FileDown,
};
export type RowIcon = keyof typeof ICONS;

export type RowAction =
  | { label: string; href: string; icon?: RowIcon; external?: boolean; primary?: boolean; pdfName?: string }
  | { label: string; action: (fd: FormData) => Promise<void>; fields: Record<string, string | number>; icon?: RowIcon; danger?: boolean; confirm?: string };

const isLink = (a: RowAction): a is Extract<RowAction, { href: string }> => "href" in a;

/**
 * Действия за ред от списък: основните се виждат като бутони (на големи екрани),
 * а всички са в падащо меню „⋯“. Изтриването иска потвърждение в самото меню.
 */
export default function RowMenu({ actions, label = "Действия", slots }: { actions: RowAction[]; label?: string; slots?: number }) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<number | null>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    // меню с фиксирана позиция, за да не се реже от таблици с хоризонтално превъртане; отваря нагоре близо до долния край
    if (r) setPos(window.innerHeight - r.bottom < 320 ? { bottom: window.innerHeight - r.top + 6, right: window.innerWidth - r.right } : { top: r.bottom + 6, right: window.innerWidth - r.right });
    setOpen((o) => !o); setAsk(null);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) { setOpen(false); setAsk(null); }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    const off = () => setOpen(false);
    window.addEventListener("scroll", off, true);
    window.addEventListener("resize", off);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off); };
  }, [open]);
  if (!actions.length) return null;
  // всяко действие за печат получава и „Изтегли PDF“ (готов файл без диалога за печат)
  const base = label.replace(/^Действия за\s*/, "");
  actions = actions.flatMap((a) => isLink(a) && a.icon === "print" && !a.href.startsWith("/pdf")
    ? [{ ...a, label: a.label.replace(/\s*\/\s*PDF$/, "") }, { label: "Изтегли PDF", href: `/pdf?p=${encodeURIComponent(a.href)}&name=${encodeURIComponent(a.pdfName ?? `${a.label.replace(/\s*\/\s*PDF$/, "").replace(/^Печат$/, "")} ${base}`.trim())}`, icon: "pdf" as RowIcon, external: true }]
    : [a]);
  const primary = actions.filter((a) => isLink(a) && a.primary).slice(0, 2);
  return (
    <div ref={ref} className="relative flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {primary.map((a) => {
        const l = a as Extract<RowAction, { href: string }>; const Icon = ICONS[l.icon ?? "view"];
        return (
          <Link key={l.label} href={l.href} title={l.label} aria-label={l.label} className="hidden h-9 w-9 place-items-center rounded-lg bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 transition hover:bg-emerald-600 hover:text-white lg:grid">
            <Icon size={16} />
          </Link>
        );
      })}
      {/* празни места, за да са подравнени редовете в списъка */}
      {Array.from({ length: Math.max(0, (slots ?? 0) - primary.length) }, (_, k) => <span key={k} className="hidden h-9 w-9 lg:block" />)}
      <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}
        className={"grid h-9 w-9 place-items-center rounded-lg text-slate-500 ring-1 transition hover:bg-slate-100 hover:text-slate-900 " + (open ? "bg-slate-100 ring-slate-300" : "ring-slate-200")}>
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div role="menu" style={pos} className="fixed z-50 max-h-[70vh] w-64 overflow-y-auto rounded-xl bg-white py-1 text-sm shadow-xl ring-1 ring-slate-200">
          {actions.map((a, i) => {
            const Icon = ICONS[a.icon ?? (isLink(a) ? "view" : "delete")];
            if (isLink(a)) {
              const cls = "flex items-center gap-3 px-3.5 py-2.5 text-slate-700 hover:bg-slate-50";
              return a.external
                ? <a key={i} role="menuitem" href={a.href} className={cls} onClick={() => setOpen(false)}><Icon size={16} className="text-slate-400" />{a.label}</a>
                : <Link key={i} role="menuitem" href={a.href} className={cls} onClick={() => setOpen(false)}><Icon size={16} className="text-slate-400" />{a.label}</Link>;
            }
            if (ask === i) return (
              <form key={i} action={a.action} className="m-1.5 rounded-lg bg-rose-50 p-2.5 ring-1 ring-rose-100">
                {Object.entries(a.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                <p className="text-xs text-rose-900">{a.confirm ?? "Сигурни ли сте?"}</p>
                <div className="mt-2 flex gap-2">
                  <button className="h-8 flex-1 rounded-lg bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700">Да</button>
                  <button type="button" onClick={() => setAsk(null)} className="h-8 flex-1 rounded-lg bg-white text-xs font-medium text-slate-700 ring-1 ring-slate-200">Отказ</button>
                </div>
              </form>
            );
            return (
              <form key={i} action={a.action} onSubmit={(e) => { if (a.danger || a.confirm) { e.preventDefault(); setAsk(i); } }}>
                {Object.entries(a.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                <button role="menuitem" className={"flex w-full items-center gap-3 px-3.5 py-2.5 text-left " + (a.danger ? "border-t border-slate-100 text-rose-700 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50")}>
                  <Icon size={16} className={a.danger ? "text-rose-500" : "text-slate-400"} />{a.label}
                </button>
              </form>
            );
          })}
        </div>
      )}
    </div>
  );
}
