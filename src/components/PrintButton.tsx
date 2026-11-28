"use client";
import { FileDown, Printer } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

/** Два отделни бутона: „Печат“ (диалог на браузъра) и „PDF“ (сваля готов файл). */
export default function PrintButton({ name }: { name?: string }) {
  const path = usePathname(), sp = useSearchParams();
  const target = path + (sp.toString() ? `?${sp}` : "");
  const pdf = () => {
    const title = name ?? document.querySelector("main h1")?.textContent?.trim() ?? document.title;
    window.location.href = `/pdf?p=${encodeURIComponent(target)}&name=${encodeURIComponent(title)}`;
  };
  const cls = "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition print:hidden";
  return (
    <span className="inline-flex gap-2 print:hidden">
      <button type="button" onClick={pdf} className={cls + " bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"}><FileDown size={16} />Изтегли PDF</button>
      <button type="button" onClick={() => window.print()} className={cls + " bg-white ring-1 ring-slate-200 hover:bg-slate-50"}><Printer size={16} />Печат</button>
    </span>
  );
}
