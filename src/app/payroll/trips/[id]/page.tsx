import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import Entries from "@/components/Entries";
import DateInput from "@/components/DateInput";
import Letterhead from "@/components/Letterhead";
import { db } from "@/lib/db";
import { listTrips, tripCost } from "@/lib/payroll-more";
import { deleteTrip, payTripAdvance, reportTrip, unreportTrip } from "@/lib/payroll-more-actions";
import { docEntries, getCompany, listEmployees, NOW } from "@/lib/queries";
import { input } from "@/lib/styles";
import { longDate, money } from "@/lib/format";
import TripForm from "../TripForm";

export const dynamic = "force-dynamic";

export default async function TripPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const pg = await db();
  const t = (await listTrips(pg, id))[0];
  if (!t) notFound();
  const [company, emps, entries] = await Promise.all([getCompany(), listEmployees(), docEntries("trip", id)]);
  const role = emps.find((e) => e.id === t.employee_id)?.role ?? "";
  const c = tripCost(t), diff = c.total - t.advance;
  const btn = "h-11 rounded-xl px-4 text-sm font-semibold text-white";
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/payroll/trips" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Командировки</Link>
        <PrintButton name={`komandirovka-${t.order_no}`} />
      </div>
      <div className="print:hidden"><Notice err={sp.err} ok={sp.saved && "Записано."} /></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <div className="space-y-6">
          <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200 print:ring-0 md:p-10">
            <Letterhead />
            <div className="border-b border-slate-200 pb-4 text-center">
              <p className="lh-hide text-xs uppercase tracking-wide text-slate-500">{company.name} · ЕИК {company.eik}</p>
              <h1 className="mt-1 text-xl font-semibold">Заповед за командировка № {t.order_no}</h1>
              <p className="text-sm text-slate-500">{longDate(t.date_from)}</p>
            </div>
            <p className="mt-4 text-sm leading-relaxed">
              На основание чл. 121 от Кодекса на труда и Наредбата за командировките {t.abroad ? "в чужбина" : "в страната"} командировам <b>{t.name}</b>{role ? `, ${role}` : ""}, в <b>{t.destination}</b> за срок от {longDate(t.date_from)} до {longDate(t.date_to)} ({String(t.days).replace(".", ",")} дни){t.purpose ? ` със задача: ${t.purpose}` : ""}.
              Да се изплатят дневни по {money(t.daily_rate)} на ден{t.lodging ? ", квартирни" : ""}{t.travel ? " и пътни" : ""} срещу документи{t.advance ? `. Да се отпусне аванс ${money(t.advance)}` : ""}. Командированият да представи отчет до 7 дни след връщането.
            </p>
            <div className="mt-10 grid grid-cols-2 gap-8 text-sm"><p className="border-t border-slate-300 pt-2">Управител</p><p className="border-t border-slate-300 pt-2">Запознат: {t.name}</p></div>

            <h2 className="mt-10 border-t border-slate-200 pt-6 text-center text-lg font-semibold">Отчет за командировката</h2>
            <table className="mt-3 w-full text-sm"><tbody>
              <tr><td className="py-1.5">Дневни: {String(t.days).replace(".", ",")} дни × {money(t.daily_rate)}</td><td className="text-right tabular-nums">{money(c.perDiem)}</td></tr>
              <tr><td className="py-1.5">Квартирни</td><td className="text-right tabular-nums">{money(t.lodging)}</td></tr>
              <tr><td className="py-1.5">Пътни</td><td className="text-right tabular-nums">{money(t.travel)}</td></tr>
              <tr><td className="py-1.5">Други</td><td className="text-right tabular-nums">{money(t.other)}</td></tr>
              <tr className="border-t border-slate-200 font-semibold"><td className="py-2">Общо разходи</td><td className="text-right tabular-nums">{money(c.total)}</td></tr>
              <tr><td className="py-1.5">Получен аванс</td><td className="text-right tabular-nums">{money(t.advance)}</td></tr>
              <tr className="font-semibold"><td className="py-2">{diff >= 0 ? "За доплащане на служителя" : "За връщане от служителя"}</td><td className="text-right tabular-nums">{money(Math.abs(diff))}</td></tr>
            </tbody></table>
            <div className="mt-10 grid grid-cols-2 gap-8 text-sm"><p className="border-t border-slate-300 pt-2">Отчел: {t.name}</p><p className="border-t border-slate-300 pt-2">Проверил: счетоводител</p></div>
          </div>
          <div className="print:hidden"><Entries entries={entries} /></div>
        </div>
        <div className="space-y-4 print:hidden">
          <Card className="p-5 space-y-4">
            {t.advance > 0 && (t.advance_payment_id ? <p className="text-sm text-emerald-800">Аванс {money(t.advance)} е изплатен.</p> : (
              <form action={payTripAdvance} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={t.id} />
                <label className="text-sm">Дата на аванса<DateInput name="date" defaultValue={t.date_from < NOW.date ? t.date_from : NOW.date} className={input + " mt-1"} /></label>
                <button className={btn + " bg-sky-600 hover:bg-sky-700"}>Изплати аванс {money(t.advance)}</button>
              </form>
            ))}
            {t.report_date ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-emerald-800">Отчетена на {longDate(t.report_date)}.</p>
                <ConfirmDelete action={unreportTrip} fields={{ id: t.id }} label="Отмени отчета" warning="Записите на отчета и доплащането или връщането ще се махнат." />
              </div>
            ) : (
              <form action={reportTrip} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={t.id} />
                <label className="text-sm">Дата на отчета<DateInput name="date" defaultValue={t.date_to < NOW.date ? t.date_to : NOW.date} className={input + " mt-1"} /></label>
                <button className={btn + " bg-emerald-600 hover:bg-emerald-700"}>Отчети и осчетоводи</button>
                <p className="w-full text-xs text-slate-500">{diff > 0 ? `Ще се запише доплащане ${money(diff)} на служителя.` : diff < 0 ? `Ще се запише връщане ${money(-diff)} от служителя.` : "Разходите са равни на аванса."}</p>
              </form>
            )}
          </Card>
          {!t.report_date && <details className="rounded-2xl bg-white p-5 ring-1 ring-slate-200"><summary className="cursor-pointer font-semibold">Редактирай</summary><div className="mt-3"><TripForm t={t} emps={emps} today={NOW.date} /></div></details>}
          {!t.report_date && <ConfirmDelete action={deleteTrip} fields={{ id: t.id }} label="Изтрий командировката" warning="Командировката и изплатеният аванс ще се премахнат." />}
        </div>
      </div>
    </>
  );
}
