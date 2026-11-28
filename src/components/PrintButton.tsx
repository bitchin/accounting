"use client";
import { FileDown, FileText, Printer } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

/** Отделни бутони: „Изтегли PDF“ и „Изтегли Word“ (готов файл от сървъра) и „Печат“ (диалог на браузъра).
 *  word={false} за широки справки, които не са документ за редактиране; files={false} когато страницата
 *  има неща, които още не са запазени (тогава става само печат). */
export default function PrintButton({ name, word = true, files = true }: { name?: string; word?: boolean; files?: boolean }) {
  const path = usePathname(), sp = useSearchParams();
  const target = path + (sp.toString() ? `?${sp}` : "");
  const go = (kind: "pdf" | "docx") => {
    const title = name ?? document.querySelector("main h1")?.textContent?.trim() ?? document.title;
    window.location.href = `/${kind}?p=${encodeURIComponent(target)}&name=${encodeURIComponent(title)}`;
  };
  const cls = "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition print:hidden";
  return (
    <span className="inline-flex flex-wrap gap-2 print:hidden">
      {files && <button type="button" onClick={() => go("pdf")} className={cls + " bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"}><FileDown size={16} />Изтегли PDF</button>}
      {files && word && <button type="button" onClick={() => go("docx")} title="Файл за Word, който може да се редактира" className={cls + " bg-white text-blue-700 ring-1 ring-slate-200 hover:bg-blue-50"}><FileText size={16} />Изтегли Word</button>}
      <button type="button" onClick={() => window.print()} className={cls + " bg-white ring-1 ring-slate-200 hover:bg-slate-50"}><Printer size={16} />Печат</button>
    </span>
  );
}
