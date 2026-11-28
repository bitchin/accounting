import { FileSpreadsheet } from "lucide-react";

/** Бутон за сваляне на справката като Excel (.xlsx). */
export default function ExcelLink({ r, params = {}, label = "Excel" }: { r: string; params?: Record<string, string | number | undefined>; label?: string }) {
  const q = new URLSearchParams({ r });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  return <a href={`/export?${q}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-emerald-800 ring-1 ring-slate-200 hover:bg-slate-50 print:hidden"><FileSpreadsheet size={16} />{label}</a>;
}
