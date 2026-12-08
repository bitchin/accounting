import { AlertTriangle, CheckCircle2 } from "lucide-react";
import LinkedText from "./LinkedText";

/** Съобщение след действие: ?err=... (грешка) или успех. Местата в програмата в текста стават линкове (виж LinkedText). */
export default function Notice({ err, ok, newTab }: { err?: string; ok?: string | false; newTab?: boolean }) {
  if (err) return <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-100"><AlertTriangle size={18} className="mt-px shrink-0" /><span><LinkedText text={err} newTab={newTab} /></span></div>;
  if (ok) return <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100"><CheckCircle2 size={18} className="shrink-0" /><span><LinkedText text={ok} newTab={newTab} /></span></div>;
  return null;
}
