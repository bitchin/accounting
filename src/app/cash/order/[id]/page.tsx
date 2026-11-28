import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import PrintButton from "@/components/PrintButton";
import { getCompany, getPayment } from "@/lib/queries";
import { money } from "@/lib/format";
import { eurWords } from "@/lib/words";
import Letterhead, { CompanySign } from "@/components/Letterhead";

export const dynamic = "force-dynamic";
const dmy = (d: string) => d.split("-").reverse().join(".");

/** Приходен (ПКО) или разходен (РКО) касов ордер за плащане в брой. */
export default async function CashOrder({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [p, co] = await Promise.all([getPayment(id), getCompany()]);
  if (!p) notFound();
  const viaCash = p.money_account === "501", transfer = !viaCash && p.counter_account === "501";
  if (!viaCash && !transfer) notFound();
  // посока от гледна точка на касата
  const cashIn = viaCash ? p.direction === "in" : p.direction === "out";
  const title = cashIn ? "ПРИХОДЕН КАСОВ ОРДЕР" : "РАЗХОДЕН КАСОВ ОРДЕР";
  const counter = p.entries.find((e) => e.account !== "501" && (cashIn ? e.credit : e.debit));
  const who = p.party ?? (transfer ? "Разплащателна сметка" : "");
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/bank/${id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Плащането</Link>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6 text-sm ring-1 ring-slate-200 print:ring-0 md:p-10">
        <Letterhead />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="lh-hide"><p className="font-semibold">{co.name}</p><p className="text-slate-500">ЕИК {co.eik}</p></div>
          <div className="text-right"><p className="text-xs uppercase tracking-wide text-slate-500">№ {String(id).padStart(6, "0")}</p><p>{dmy(p.date)}</p></div>
        </div>
        <h1 className="mt-6 text-center text-lg font-semibold tracking-wide">{title}</h1>
        <table className="mt-6 w-full">
          <tbody className="divide-y divide-slate-100">
            <tr><td className="w-44 py-2 text-slate-500">{cashIn ? "Получено от" : "Изплатено на"}</td><td className="py-2 font-medium">{who || "........................................"}</td></tr>
            <tr><td className="py-2 text-slate-500">Основание</td><td className="py-2">{p.description}{p.invoice_number ? ` (ф-ра № ${p.invoice_number})` : ""}</td></tr>
            <tr><td className="py-2 text-slate-500">Сума</td><td className="py-2 text-lg font-semibold tabular-nums">{money(p.amount)}</td></tr>
            <tr><td className="py-2 text-slate-500">Словом</td><td className="py-2">{eurWords(p.amount)}</td></tr>
            <tr><td className="py-2 text-slate-500">Кореспондираща сметка</td><td className="py-2 font-mono">{counter ? `${counter.account} ${counter.name}` : "—"}</td></tr>
          </tbody>
        </table>
        <div className="mt-12 grid grid-cols-2 gap-8 sm:grid-cols-4">
          {["Ръководител", "Гл. счетоводител", "Касиер", cashIn ? "Внесъл" : "Получил"].map((r) => (
            <div key={r} className="flex flex-col justify-end">{r === "Ръководител" ? <CompanySign /> : null}<p className="mt-8 border-t border-slate-300 pt-1 text-xs text-slate-500">{r}</p></div>
          ))}
        </div>
      </div>
    </>
  );
}
