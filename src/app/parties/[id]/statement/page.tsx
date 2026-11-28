import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import Letterhead, { CompanySign } from "@/components/Letterhead";
import { partyStatement } from "@/lib/ledger";
import { getCompany, NOW } from "@/lib/queries";
import { input } from "@/lib/styles";
import { longDate, money } from "@/lib/format";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";
const dmy = (d: string) => d.split("-").reverse().join(".");

export default async function Statement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asof?: string; letter?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? "") ? sp.asof! : NOW.date;
  const [s, co] = await Promise.all([partyStatement(Number(id), asOf), getCompany()]);
  if (!s) notFound();
  const open = s.invoices.filter((i) => i.total !== i.paid);
  const letter = !!sp.letter;
  const net = s.receivable - s.payable;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/parties/${id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{s.party.name}</Link>
        <div className="flex flex-wrap gap-2">
          <Link href={`?asof=${asOf}${letter ? "" : "&letter=1"}`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{letter ? "Справка" : "Потвърдително писмо"}</Link>
          <PrintButton />
        </div>
      </div>
      <form className="mb-5 flex flex-wrap items-end gap-3 print:hidden">
        {letter && <input type="hidden" name="letter" value="1" />}
        <label className="text-sm">Към дата<DateInput name="asof" defaultValue={asOf} className={input + " mt-1 h-11 w-44"} /></label>
        <button className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white">Покажи</button>
      </form>

      {letter ? (
        <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6 text-sm leading-relaxed ring-1 ring-slate-200 print:ring-0 md:p-10">
          <Letterhead />
          <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="lh-hide"><p className="font-semibold">{co.name}</p><p className="text-slate-500">ЕИК {co.eik}{co.address ? `, ${co.address}` : ""}</p></div>
            <div className="text-right"><p>До: <b>{s.party.name}</b></p>{s.party.eik && <p className="text-slate-500">ЕИК {s.party.eik}</p>}</div>
          </div>
          <h1 className="mt-6 text-center text-lg font-semibold">ПОТВЪРДИТЕЛНО ПИСМО</h1>
          <p className="text-center text-slate-500">за салдо към {longDate(asOf)}</p>
          <p className="mt-6">Уважаеми партньори,</p>
          <p className="mt-3">Във връзка с годишното приключване молим да потвърдите салдото по разчетите ни към {dmy(asOf)}. Според нашето счетоводство:</p>
          <table className="my-4 w-full tabular-nums">
            <tbody className="divide-y divide-slate-100">
              <tr><td className="py-2">Вие ни дължите (вземане за нас)</td><td className="py-2 text-right font-semibold">{money(s.receivable)}</td></tr>
              <tr><td className="py-2">Ние ви дължим (задължение за нас)</td><td className="py-2 text-right font-semibold">{money(s.payable)}</td></tr>
            </tbody>
          </table>
          {open.length > 0 && <>
            <p>Салдото включва следните неплатени фактури:</p>
            <ul className="mt-2 list-disc pl-5">{open.map((i) => <li key={i.id}>ф-ра № {i.number} от {dmy(i.date)}: {money(i.total - i.paid)}{i.kind === "in" ? " (ваша фактура)" : ""}</li>)}</ul>
          </>}
          <p className="mt-4">Моля, потвърдете или посочете разликата в срок до 14 дни.</p>
          <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-2">
            <div><p className="text-slate-500">За {co.name}:</p><CompanySign className="-mb-8" /><p className="mt-10 border-t border-slate-300 pt-1">{co.manager || "подпис"}</p></div>
            <div><p className="text-slate-500">Потвърждаваме / не потвърждаваме:</p><p className="mt-10 border-t border-slate-300 pt-1">{s.party.name}, подпис и печат</p></div>
          </div>
        </div>
      ) : (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Справка: {s.party.name}</h1>
          <p className="mb-5 text-slate-500">Разчети към {dmy(asOf)}</p>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card className="p-4"><p className="text-sm text-slate-600">Те ни дължат</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(s.receivable)}</p></Card>
            <Card className="p-4"><p className="text-sm text-slate-600">Ние им дължим</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(s.payable)}</p></Card>
            <Card className="p-4"><p className="text-sm text-slate-600">Нетно</p><p className={cx("mt-1 text-xl font-semibold tabular-nums", net < 0 && "text-rose-700")}>{net >= 0 ? "+" : "−"}{money(Math.abs(net))}</p></Card>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[640px] whitespace-nowrap text-sm tabular-nums">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-3">Фактура</th><th className="px-3 py-3">Дата</th><th className="px-3 py-3">Падеж</th><th className="px-3 py-3">Вид</th><th className="px-3 py-3 text-right">Сума</th><th className="px-3 py-3 text-right">Платено</th><th className="px-3 py-3 text-right">Остава</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {s.invoices.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-slate-500">Няма фактури до тази дата.</td></tr>}
                {s.invoices.map((i) => (
                  <tr key={i.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2"><Link href={`/invoices/${i.id}`} className="text-emerald-700 hover:underline">{i.number}</Link></td>
                    <td className="px-3 py-2">{dmy(i.date)}</td>
                    <td className={cx("px-3 py-2", i.total > i.paid && i.due < asOf && "font-medium text-rose-700")}>{dmy(i.due)}</td>
                    <td className="px-3 py-2">{i.kind === "out" ? "Продажба" : "Покупка"}</td>
                    <td className="px-3 py-2 text-right">{money(i.total)}</td><td className="px-3 py-2 text-right">{money(i.paid)}</td><td className="px-3 py-2 text-right font-medium">{i.total - i.paid ? money(i.total - i.paid) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}
