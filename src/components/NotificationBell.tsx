"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useDeviceNotify } from "./DeviceNotify";

export type BellItem = { key: string; title: string; detail: string; due: string | null; href: string; level: "overdue" | "today" | "soon" };
const dmy = (d: string) => d.split("-").reverse().slice(0, 2).join(".");

/** Камбанка: просрочени, днешни и наближаващи задачи и срокове. */
export default function NotificationBell({ items, align = "right" }: { items: BellItem[]; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDeviceNotify(items.filter((i) => i.level !== "soon").map((i) => ({ title: i.title, href: i.href })));
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const hot = items.filter((i) => i.level !== "soon").length;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={`Известия (${items.length})`} onClick={() => setOpen((o) => !o)} className="relative grid h-10 w-10 place-items-center rounded-full text-slate-600 hover:bg-slate-100">
        <Bell size={20} />
        {items.length > 0 && <span className={"absolute right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold text-white " + (hot ? "bg-rose-500" : "bg-amber-500")}>{items.length > 9 ? "9+" : items.length}</span>}
      </button>
      {open && (
        <div className={"absolute top-12 z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200 " + (align === "right" ? "right-0" : "left-0")}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><p className="font-semibold">Известия</p><Link href="/tasks" onClick={() => setOpen(false)} className="text-sm font-medium text-emerald-700 hover:underline">Всички задачи</Link></div>
          {items.length === 0 ? <p className="p-4 text-sm text-slate-500">Няма нищо спешно. Чудесно!</p> : (
            <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
              {items.map((i) => (
                <li key={i.key}><Link href={i.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-slate-50">
                  <span className={"mt-1.5 h-2 w-2 shrink-0 rounded-full " + (i.level === "overdue" ? "bg-rose-500" : i.level === "today" ? "bg-amber-500" : "bg-sky-400")} />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{i.title}</span><span className="line-clamp-2 block text-xs text-slate-500">{i.detail}</span></span>
                  {i.due && <span className={"shrink-0 text-xs font-semibold tabular-nums " + (i.level === "overdue" ? "text-rose-600" : "text-slate-500")}>{i.level === "today" ? "днес" : dmy(i.due)}</span>}
                </Link></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
