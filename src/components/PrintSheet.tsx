import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import PrintButton from "./PrintButton";

/** Общ изглед за печат: лента с „назад“ и „PDF“ и „Печат“ (не се печатат) и лист A4. */
export default function PrintSheet({ back, backLabel, actions, children }: { back: string; backLabel: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={back} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{backLabel}</Link>
        <div className="flex flex-wrap gap-2">{actions}<PrintButton /></div>
      </div>
      <article className="print-sheet mx-auto max-w-[210mm] rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-12">{children}</article>
    </>
  );
}
