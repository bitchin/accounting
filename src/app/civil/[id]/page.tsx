import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import Entries from "@/components/Entries";
import { db } from "@/lib/db";
import { docEntries, getCompany, NOW } from "@/lib/queries";
import { calcCivil } from "@/lib/civil";
import { deleteCivil, payCivil } from "@/lib/civil-actions";
import { input } from "@/lib/styles";
import { longDate, money } from "@/lib/format";
import CivilForm from "../CivilForm";
import DateInput from "@/components/DateInput";
import Letterhead from "@/components/Letterhead";

export const dynamic = "force-dynamic";

export default async function CivilDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string; paid?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const pg = await db();
  const c = (await pg.query<{ id: number; name: string; egn: string; description: string; date: string; amount: number; insured: boolean; iban: string | null; paid_on: string | null }>(
    "select id, name, egn, description, date::text, amount, insured, iban, paid_on::text from civil_contracts where id=$1", [id])).rows[0];
  if (!c) notFound();
  const [company, entries] = await Promise.all([getCompany(), docEntries("civil", id)]);
  const x = calcCivil(c.amount, c.insured);
  const rows: [string, number, boolean?][] = [
    ["Брутно възнаграждение", x.amount, true],
    ["Нормативно признати разходи 25%", -(x.amount - x.taxable)],
    ["Облагаем доход", x.taxable, true],
    ["Пенсия (ДОО)", -x.empPension], ["Втора пенсия (ДЗПО)", -x.empDzpo], ["Здравно осигуряване", -x.empZo],
    ["Данък 10%", -x.tax],
    ["Сума за получаване", x.net, true],
  ];
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/civil" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Граждански договори</Link>
        <PrintButton />
      </div>
      <div className="print:hidden"><Notice err={sp.err} ok={(sp.saved && "Записано и осчетоводено.") || (sp.paid && "Платено: сумата към изпълнителя и данъците към НАП.")} /></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200 print:ring-0 md:p-10">
            <Letterhead />
            <div className="border-b border-slate-200 pb-4 text-center">
              <p className="lh-hide text-xs uppercase tracking-wide text-slate-500">{company.name} · ЕИК {company.eik}</p>
              <h1 className="mt-1 text-xl font-semibold">Сметка за изплатени суми</h1>
              <p className="text-sm text-slate-500">по граждански договор № {c.id} от {longDate(c.date)}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 border-b border-slate-200 py-4 text-sm">
              <div><p className="text-xs text-slate-500">Изпълнител</p><p className="font-medium">{c.name}</p></div>
              <div><p className="text-xs text-slate-500">ЕГН</p><p className="font-medium">{c.egn}</p></div>
              <div className="col-span-2"><p className="text-xs text-slate-500">Извършена работа</p><p className="font-medium">{c.description}</p></div>
            </div>
            <table className="mt-2 w-full text-sm"><tbody>
              {rows.map(([l, v, s], i) => <tr key={i} className={s ? "border-t border-slate-200 font-semibold" : ""}><td className="py-2">{l}</td><td className="py-2 text-right tabular-nums">{v < 0 ? "−" : ""}{money(Math.abs(v))}</td></tr>)}
            </tbody></table>
            <p className="mt-4 text-xs text-slate-500">Осигуровки за сметка на възложителя: {money(x.erTotal)}.{c.insured ? "" : " Лицето не подлежи на осигуряване по този договор."}</p>
            <div className="mt-12 grid grid-cols-2 gap-8 text-sm"><p className="border-t border-slate-300 pt-2">Възложител</p><p className="border-t border-slate-300 pt-2">Изпълнител (получил сумата)</p></div>
          </div>
          <div className="print:hidden"><Entries entries={entries} /></div>
        </div>
        <div className="space-y-4 print:hidden">
          <Card className="p-5">
            {c.paid_on ? <p className="text-sm font-semibold text-emerald-800">Платено на {longDate(c.paid_on)}</p> : <>
              <h2 className="font-semibold">Плащане</h2>
              <p className="mt-1 text-sm text-slate-600">{money(x.net)} към изпълнителя и {money(x.empTotal + x.tax + x.erTotal)} към НАП.</p>
              <form action={payCivil} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={c.id} />
                <label className="text-sm">Дата<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
                <button className="h-12 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Плати по банка</button>
              </form>
            </>}
          </Card>
          {!c.paid_on && <details className="rounded-2xl bg-white p-5 ring-1 ring-slate-200"><summary className="cursor-pointer font-semibold">Редактирай</summary><div className="mt-3"><CivilForm c={c} today={NOW.date} /></div></details>}
          {!c.paid_on && <ConfirmDelete action={deleteCivil} fields={{ id: c.id }} label="Изтрий договора" warning="Записите му ще се премахнат." />}
        </div>
      </div>
    </>
  );
}
