import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { annualCoef, partialVat } from "@/lib/vat-extra";
import { applyAnnualCorrection, removeAnnualCorrection, saveVatSettings } from "@/lib/vat-extra-actions";
import { money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";
const c2 = (x: number) => x.toFixed(2).replace(".", ",");

export default async function VatSettings({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; saved?: string; applied?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year;
  const pg = await db();
  const st = (await pg.query<{ vat_cash: boolean; vat_coef: string | null }>("select vat_cash, vat_coef::text from settings where id=1")).rows[0];
  const coefSet = st?.vat_coef != null ? Number(st.vat_coef) : null;
  const a = await annualCoef(pg, y);
  const pv = await partialVat(pg, y);
  const vatTotal = pv.reduce((s, r) => s + r.vat, 0);
  const applied = coefSet ?? 1;
  const correction = Math.round(vatTotal * a.coef) - Math.round(vatTotal * applied);
  const saved = (await pg.query<{ coef: string; correction: number }>("select coef::text, correction from vat_coef_year where year=$1", [y])).rows[0];
  return (
    <>
      <Link href="/vat" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />ДДС</Link>
      <PageHeader title="Особени режими по ДДС" subtitle="Касова отчетност и частичен данъчен кредит" />
      <Notice err={sp.err} ok={(sp.saved && "Настройките са запазени.") || (sp.applied && "Годишната корекция е записана и ще влезе в декларацията за декември.")} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="font-semibold">Настройки</h2>
          <form action={saveVatSettings} className="mt-3 space-y-4">
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="vat_cash" defaultChecked={st?.vat_cash} className="mt-0.5 h-4 w-4 accent-emerald-600" /><span><b className="block">Касова отчетност (чл. 151а ЗДДС)</b><span className="text-slate-600">За фирми с оборот до 500 000 лв. (255 645,94 €) за последните 12 месеца, след заявление до НАП. Проверете актуалния праг. ДДС по продажбите се дължи, а по покупките се приспада едва когато фактурата е платена. Не важи за доставки в ЕС, износ и протоколи.</span></span></label>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="partial" defaultChecked={coefSet != null} className="mt-0.5 h-4 w-4 accent-emerald-600" /><span><b className="block">Частичен данъчен кредит (чл. 73 ЗДДС)</b><span className="text-slate-600">Когато фирмата прави и облагаеми, и освободени доставки (напр. финансови услуги, наем на жилища). При покупка може да отбележите „частичен кредит“ и ДДС се приспада по коефициента.</span></span></label>
            <label className="block text-sm">Коефициент за текущата година (от предходната)<input name="vat_coef" inputMode="decimal" defaultValue={coefSet != null ? c2(coefSet) : c2(a.coef)} className={input + " mt-1 max-w-40"} /></label>
            <button className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Запази</button>
          </form>
        </Card>

        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Годишен коефициент {y}</h2>
            <div className="flex gap-1">{[NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/vat/settings?y=${x}`} className={cx("rounded-lg px-3 py-1 text-sm ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "ring-slate-200")}>{x}</Link>)}</div>
          </div>
          <div className="mt-3 space-y-1 text-sm">
            <p className="flex justify-between"><span className="text-slate-600">Доставки с право на кредит</span><span className="tabular-nums">{money(a.taxable)}</span></p>
            <p className="flex justify-between"><span className="text-slate-600">Освободени доставки</span><span className="tabular-nums">{money(a.exempt)}</span></p>
            <p className="flex justify-between border-t border-slate-100 pt-1"><span className="font-medium">Коефициент (закръглен нагоре)</span><b className="tabular-nums">{c2(a.coef)}</b></p>
          </div>
          <h3 className="mt-4 text-sm font-semibold">ДДС по покупки с частичен кредит</h3>
          {pv.length === 0 ? <p className="mt-1 text-sm text-slate-500">Няма такива покупки през {y}.</p> : (
            <table className="mt-1 w-full text-sm"><tbody className="divide-y divide-slate-100">
              {pv.map((r) => <tr key={r.m}><td className="py-1">{monthName(r.m - 1)}</td><td className="text-right tabular-nums">{money(r.base)}</td><td className="text-right tabular-nums">{money(r.vat)}</td></tr>)}
            </tbody></table>
          )}
          {pv.length > 0 && <>
            <p className="mt-3 text-sm">Приспаднат през годината по {c2(applied)}: <b>{money(Math.round(vatTotal * applied))}</b>. По годишния коефициент: <b>{money(Math.round(vatTotal * a.coef))}</b>.</p>
            <p className="mt-1 text-sm">Корекция в декларацията за декември, клетка 43: <b className={correction >= 0 ? "text-emerald-700" : "text-rose-700"}>{correction >= 0 ? "+" : "−"}{money(Math.abs(correction))}</b></p>
          </>}
          {saved ? <div className="mt-3 space-y-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100">
              <p>Записана корекция {money(saved.correction)} при коефициент {c2(Number(saved.coef))}.</p>
              <ConfirmDelete small action={removeAnnualCorrection} fields={{ year: y }} label="Премахни" warning="Корекцията ще се премахне." />
            </div>
            : (pv.length > 0 || a.total > 0) && (
              <form action={applyAnnualCorrection} className="mt-3 space-y-2">
                <input type="hidden" name="year" value={y} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="next" defaultChecked className="h-4 w-4 accent-emerald-600" />Използвай {c2(a.coef)} като коефициент за следващата година</label>
                <button className="h-10 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Запиши годишната корекция</button>
              </form>
            )}
        </Card>
      </div>
      <div className="mt-6"><Explain title="Как работи частичният кредит">
        През годината ДДС по общите покупки се приспада по коефициента от предходната година. В декември коефициентът се преизчислява с реалните доставки за годината и разликата се коригира в декларацията. Неприспаднатата част от ДДС става разход (сметка 609) при приключване на месеца.
      </Explain></div>
    </>
  );
}
