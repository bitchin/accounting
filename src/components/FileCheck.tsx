import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { Issue } from "@/lib/nap-check";
import LinkedText from "./LinkedText";

/** Резултатът от проверката на файловете за НАП: какво е наред и какво трябва да се поправи преди подаване. */
export default function FileCheck({ issues, what, detail = "дължини, суми, дати, номерация и дали сумите се връзват", errText = "НАП вероятно ще върне файла. Поправете ги преди подаване." }: { issues: Issue[]; what: string; detail?: string; errText?: string }) {
  const errors = issues.filter((i) => i.level === "error"), warns = issues.filter((i) => i.level === "warn");
  if (!issues.length) return (
    <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100"><CheckCircle2 size={18} className="mt-0.5 shrink-0" />Проверих {what} поле по поле: {detail}. Всичко е наред.</p>
  );
  const row = (i: Issue, k: number) => (
    <li key={k} className="flex gap-2"><span className="shrink-0 font-mono text-xs leading-5 opacity-70">{i.file}{i.line ? ` ред ${i.line}` : ""}{i.field ? ` · ${i.field}` : ""}</span><span><LinkedText text={i.msg} /></span></li>
  );
  return (
    <div className="mt-3 space-y-2 text-sm">
      {errors.length > 0 && (
        <div className="rounded-xl bg-rose-50 p-3 text-rose-950 ring-1 ring-rose-100">
          <p className="flex items-center gap-2 font-semibold"><XCircle size={18} />{errors.length === 1 ? "1 грешка" : `${errors.length} грешки`}: {errText}</p>
          <ul className="mt-2 space-y-1">{errors.slice(0, 20).map(row)}</ul>
          {errors.length > 20 && <p className="mt-1">… и още {errors.length - 20}.</p>}
        </div>
      )}
      {warns.length > 0 && (
        <div className="rounded-xl bg-amber-50 p-3 text-amber-950 ring-1 ring-amber-100">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} />{warns.length === 1 ? "1 предупреждение" : `${warns.length} предупреждения`}: проверете ги, но файлът може да се подаде.</p>
          <ul className="mt-2 space-y-1">{warns.slice(0, 20).map(row)}</ul>
        </div>
      )}
    </div>
  );
}
