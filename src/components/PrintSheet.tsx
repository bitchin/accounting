import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import PrintButton from "./PrintButton";
import Letterhead from "./Letterhead";

/** Общ изглед за печат: лента с „назад“, „PDF“, „Word“ и „Печат“ (не се печатат) и лист A4 с бланката на фирмата.
 *  letterhead={false} за официални формуляри (платежно, декларации), които не са на бланка. */
export default function PrintSheet({ back, backLabel, actions, children, letterhead = true, name }: { back: string; backLabel: string; actions?: ReactNode; children: ReactNode; letterhead?: boolean; name?: string }) {
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={back} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{backLabel}</Link>
        <div className="flex flex-wrap gap-2">{actions}<PrintButton name={name} /></div>
      </div>
      <article className="print-sheet mx-auto max-w-[210mm] rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-12">{letterhead && <Letterhead />}{children}</article>
    </>
  );
}
