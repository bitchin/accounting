import Link from "next/link";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import PrintButton from "@/components/PrintButton";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getCompany, NOW } from "@/lib/queries";
import { yearChecks, yearEnd } from "@/lib/yearend";
import { closeYear, reopenYear } from "@/lib/yearend-actions";
import { lockPeriod } from "@/lib/lock-actions";
import { db, lockedUntil } from "@/lib/db";
import { money, monthName } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function YearEnd({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; closed?: string; locked?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year;
  const [r, checks, company, lu] = await Promise.all([yearEnd(y), yearChecks(y, NOW), getCompany(), db().then(lockedUntil)]);
  const yearLocked = !!lu && lu >= `${y}-12-31`;
  const b = r.balance;
  const allOk = checks.every((c) => c.ok);
  return (
    <>
      <div className="print:hidden">
        <PageHeader title={`Годишно приключване ${y}`} subtitle="Годишен финансов отчет и данъчна декларация по ЗКПО" action={<div className="flex flex-wrap gap-2"><Link href={`/yearend/gfo?y=${y}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Пълен ГФО</Link><Link href={`/yearend/zkpo?y=${y}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Декларация по чл. 92 ЗКПО</Link><PrintButton word={false} /></div>} />
        <div className="mb-4 flex gap-2">{[NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/yearend?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
        <Notice err={sp.err} ok={(sp.closed && "Годината е приключена: приходите и разходите са прехвърлени в сметка 123, а данъкът е начислен.") || (sp.locked && `Периодът е заключен до 31.12.${y}.`)} />
        {y === NOW.year && <div className="mb-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">Това е предварителен преглед. Годината свършва на 31 декември. Цифрите ще се променят до тогава.</div>}
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile tone="emerald" label="Приходи" value={money(r.totalIncome)} hint={`за ${y} г.`} />
          <StatTile tone="amber" label="Разходи" value={money(r.totalExp)} hint="всички от клас 6" />
          <StatTile tone={r.profit >= 0 ? "emerald" : "rose"} label={r.profit >= 0 ? "Печалба преди данъци" : "Загуба"} value={money(Math.abs(r.profit))} hint={`данъчна основа ${money(r.taxProfit)}`} />
          <StatTile tone="rose" label="Корпоративен данък" value={money(r.tax)} hint={`до 31.03.${y + 1}`} href={`/yearend/zkpo?y=${y}`} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5 print:ring-0">
            <p className="text-xs uppercase tracking-wide text-slate-500">{company.name} · ЕИК {company.eik}</p>
            <h2 className="mb-3 text-lg font-semibold">Отчет за приходите и разходите за {y}</h2>
            <Rows rows={[
              ["Нетни приходи от продажби", r.income.sales], ["Други приходи", r.income.other], ["Финансови приходи", r.income.finance],
              ["Общо приходи", r.totalIncome, true],
              ["Разходи за материали", -r.expenses.materials], ["Разходи за външни услуги", -r.expenses.services], ["Разходи за амортизации", -r.expenses.depr],
              ["Разходи за възнаграждения", -r.expenses.salaries], ["Разходи за осигуровки", -r.expenses.social], ["Други разходи", -r.expenses.other], ["Финансови разходи", -r.expenses.finance],
              ["Счетоводна печалба (загуба) преди данъци", r.profit, true], ["Разходи за данъци от печалбата", -r.tax], ["Нетна печалба (загуба)", r.net, true],
            ]} />
          </Card>

          <Card className="p-5 print:ring-0">
            <h2 className="mb-3 text-lg font-semibold">Счетоводен баланс към 31.12.{y}</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <Rows rows={[["А. Нетекущи (дълготрайни) активи", b.fixed], ["Б. Текущи активи", 0, true], ["Материални запаси", b.stock], ["Вземания", b.receivables], ["Парични средства", b.cash], ["Сума на актива", b.assets, true]]} />
              <Rows rows={[["А. Собствен капитал", b.equity, true], ["Основен капитал", b.capital], ["Резерви", b.reserves], ["Натрупана печалба (загуба) от минали години", b.retained], ["Текуща печалба (загуба)", b.current],
                ["Б. Задължения", b.liabilities, true], ["Към доставчици, персонал, осигуровки и др.", b.payables], ["Данъчни задължения за печалбата", b.taxPayable], ["Сума на пасива", b.total, true]]} />
            </div>
            {b.assets !== b.total && <p className="mt-3 text-sm text-rose-700">Активът и пасивът се различават с {money(Math.abs(b.assets - b.total))}. Проверете сметките за уточнение (498) с счетоводителя.</p>}
          </Card>

          <Card className="p-5 print:ring-0">
            <h2 className="mb-3 text-lg font-semibold">Годишна данъчна декларация по чл. 92 ЗКПО</h2>
            <Rows rows={[
              ["Счетоводен финансов резултат", r.profit, true],
              ...r.increases.map((i) => [`Увеличения: ${i.label}`, i.amount] as [string, number]),
              ...r.decreases.map((i) => [`Намаления: ${i.label}`, -i.amount] as [string, number]),
              ["Данъчен финансов резултат", r.taxProfit, true],
              ["Корпоративен данък 10%", r.tax, true],
            ]} />
            <p className="mt-3 text-xs text-slate-500">Декларацията се подава в НАП и данъкът се плаща до 31 март {y + 1}. Пълната декларация с пренесените загуби, авансовите вноски и данъка върху разходите е в <Link href={`/yearend/zkpo?y=${y}`} className="font-medium text-emerald-700 underline">Декларация по чл. 92 ЗКПО</Link>.</p>
          </Card>
        </div>

        <div className="space-y-4 print:hidden">
          <Card className="p-5">
            <h2 className="font-semibold">Преди приключване</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {checks.map((c) => (
                <li key={c.label} className="flex gap-2">
                  {c.ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <CircleAlert size={18} className="shrink-0 text-amber-600" />}
                  <span>{c.href && !c.ok ? <Link href={c.href} className="underline">{c.label}</Link> : c.label}{!c.ok && c.missing.length > 0 && <span className="block text-xs text-slate-500">Липсват: {c.missing.map((m) => monthName(m - 1).toLowerCase()).join(", ")}</span>}</span>
                </li>
              ))}
            </ul>
            {r.closed ? <div className="mt-4 space-y-2"><p className="text-sm font-semibold text-emerald-800">Годината е приключена.{yearLocked && " Периодът е заключен."}</p>
              {!yearLocked && <form action={lockPeriod}><input type="hidden" name="locked_until" value={`${y}-12-31`} /><input type="hidden" name="back" value={`/yearend?y=${y}`} /><button className="h-11 w-full rounded-xl text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Заключи периода до 31.12.{y}</button></form>}
              {!yearLocked && <ConfirmDelete action={reopenYear} fields={{ year: y }} label="Отмени приключването" warning="Записите за приключване ще се изтрият." />}</div> : (
              <form action={closeYear} className="mt-4"><input type="hidden" name="year" value={y} />
                <label className="mb-3 flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" name="lock" defaultChecked className="mt-0.5 h-5 w-5 shrink-0" />Заключи периода до 31.12.{y}, за да не се променят документите след приключването</label>
                <button disabled={!allOk} className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300">Приключи {y}</button>
                {!allOk && <p className="mt-2 text-xs text-slate-500">Бутонът става активен, когато всички проверки са изпълнени.</p>}
              </form>
            )}
          </Card>
          <Explain title="Какво е годишното приключване">
            В края на всяка година фирмата прави отчет: колко е спечелила (отчет за приходите и разходите) и какво притежава и дължи (баланс). От печалбата се плаща 10% корпоративен данък до 30 юни. Отчетът се публикува в Търговския регистър, а за микропредприятия е достатъчен съкратен вид.
          </Explain>
        </div>
      </div>
    </>
  );
}

function Rows({ rows }: { rows: [string, number, boolean?][] }) {
  return (
    <div className="space-y-1.5 text-sm">
      {rows.map(([l, v, s], i) => (
        <div key={i} className={cx("flex justify-between gap-4", s && "border-t border-slate-200 pt-1.5 font-semibold")}>
          <span className={s ? "" : "text-slate-600"}>{l}</span><span className="tabular-nums">{v < 0 ? "−" : ""}{money(Math.abs(v))}</span>
        </div>
      ))}
    </div>
  );
}
