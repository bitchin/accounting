import Link from "next/link";
import { CalendarClock, Coins, Landmark, Receipt } from "lucide-react";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import RowMenu from "@/components/RowMenu";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { advanceSchedule, DIV_KINDS, EXP_TAX_KINDS, EXP_TAX_RATE, taxesData } from "@/lib/taxes";
import { addDividend, addExpenseTax, allocateResult, deleteDividend, deleteExpenseTax, saveAdvance, undoAllocate } from "@/lib/taxes-actions";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";
const eur = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export default async function Taxes({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year;
  const pg = await db();
  const d = await taxesData(pg, y);
  const expTotal = d.exp.reduce((s, e) => s + Math.round((e.base * EXP_TAX_RATE) / 100), 0);
  const sched = d.mode === "none" ? [] : advanceSchedule(y, d.mode, d.expected);
  const schedTotal = sched.reduce((s, r) => s + r[2], 0);
  const divTax = d.divs.reduce((s, x) => s + x.tax, 0);
  const yearInput = <input type="hidden" name="year" value={y} />;
  return (
    <>
      <PageHeader title={`Данъци на фирмата ${y}`} subtitle="Данък върху разходите, авансови вноски по ЗКПО, дивиденти и разпределение на печалбата"
        action={<div className="flex flex-wrap gap-2"><Link href={`/taxes/payment-order?what=advance&y=${y}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Платежно: авансова вноска</Link><Link href={`/taxes/payment-order?what=exptax&y=${y - 1}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Данък върху разходите</Link><Link href={`/taxes/payment-order?what=corp&y=${y - 1}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Корпоративен данък</Link><Link href={`/taxes/payment-order?what=divtax&y=${y}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Дивиденти</Link></div>} />
      <div className="mb-4 flex gap-2">{[NOW.year - 1, NOW.year, NOW.year + 1].map((x) => <Link key={x} href={`/taxes?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
      <Notice err={sp.err} ok={sp.saved && "Записано и осчетоводено."} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile tone="rose" label="Данък върху разходите" value={money(expTotal)} hint={`до 31.03.${y + 1}`} />
        <StatTile tone="rose" label="Авансови вноски, остава" value={money(Math.max(0, schedTotal - d.advPaid))} hint={d.mode === "none" ? "не се дължат" : `от ${money(schedTotal)}`} />
        <StatTile tone="amber" label="Данък върху дивиденти" value={money(divTax)} hint={d.divs.length ? `${d.divs.length} решения` : "няма разпределени"} />
        <StatTile tone="emerald" label="Неразпределена печалба" value={money(d.retained)} hint="сметка 122" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Receipt size={18} />Данък върху разходите</h2>
          <p className="mt-1 text-sm text-slate-600">{EXP_TAX_RATE}% върху представителни разходи, социални придобивки в натура и разходи за коли за управлението. Внася се и се декларира с годишната декларация до 31 март {y + 1}.</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums">{money(expTotal)}</p>
          <p className="text-xs text-slate-500">за {y}{d.expTaxPaid ? ` · платено ${money(d.expTaxPaid)}` : ""}</p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {d.exp.map((e) => <li key={e.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0"><span className="block break-words">{e.description}</span><span className="text-xs text-slate-500">{shortDate(e.date)} · основа {money(e.base)}</span></span><span className="flex items-center gap-2 tabular-nums">{money(Math.round(e.base * EXP_TAX_RATE / 100))}<RowMenu label="Действия" actions={[
              { label: "Платежно за данъка", href: `/taxes/payment-order?what=exptax&y=${y}`, icon: "pay" },
              { label: "Изтрий", action: deleteExpenseTax, fields: { id: e.id, year: y }, danger: true, confirm: "Начисленият данък и записът му ще се изтрият." },
            ]} /></span></li>)}
          </ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-emerald-700">Добави разход</summary>
            <form action={addExpenseTax} className="mt-3 grid grid-cols-2 gap-3">
              <label className="col-span-2 text-sm">Вид<select name="kind" className={input + " mt-1"}>{Object.entries(EXP_TAX_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="col-span-2 text-sm">Описание<input name="description" placeholder="Напр. Коледно парти, ваучери за храна" className={input + " mt-1"} /></label>
              <label className="text-sm">Дата<DateInput name="date" required defaultValue={y === NOW.year ? NOW.date : `${y}-12-31`} className={input + " mt-1"} /></label>
              <label className="text-sm">Сума на разхода, €<input name="base" inputMode="decimal" required className={input + " mt-1"} /></label>
              <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Начисли данъка</button>
            </form>
          </details>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><CalendarClock size={18} />Авансови вноски по ЗКПО</h2>
          <p className="mt-1 text-sm text-slate-600">Приходи през {d.py}: {money(d.priorRevenue)}. {d.autoMode === "none" ? "Под 300 000 лв. (153 387,56 €) фирмата не е длъжна да прави авансови вноски." : d.autoMode === "monthly" ? "Над 3 000 000 лв. вноските са месечни." : "Вноските са тримесечни."}</p>
          <form action={saveAdvance} className="mt-3 grid grid-cols-2 gap-3">
            {yearInput}
            <label className="text-sm">Вид<select name="mode" defaultValue={d.mode} className={input + " mt-1"}><option value="none">Без авансови вноски</option><option value="quarterly">Тримесечни</option><option value="monthly">Месечни</option></select></label>
            <label className="text-sm">Прогнозен данък за {y}, €<input name="expected" inputMode="decimal" defaultValue={eur(d.expected)} className={input + " mt-1"} /></label>
            <button className="col-span-2 h-10 rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
          </form>
          {d.priorTax > 0 && <p className="mt-2 text-xs text-slate-500">Данъкът за {d.py} е {money(d.priorTax)}. По подразбиране прогнозата е същата.</p>}
          {sched.length > 0 && <>
            <table className="mt-3 w-full text-sm"><tbody className="divide-y divide-slate-100">
              {sched.map(([n, due, a], i) => <tr key={i} className={due < NOW.date ? "text-slate-500" : ""}><td className="py-1.5">{n}</td><td>до {shortDate(due)}</td><td className="text-right tabular-nums">{money(a)}</td></tr>)}
            </tbody></table>
            <p className="mt-2 text-sm">Общо {money(schedTotal)} · платено {money(d.advPaid)} · <b>остава {money(Math.max(0, schedTotal - d.advPaid))}</b></p>
            <p className="mt-1 text-xs text-slate-500">Плащайте от „<Go href="/bank/new?other=4541">Банка</Go>“ с основание „Корпоративен данък или авансова вноска“. Платените вноски се приспадат от годишния данък.</p>
          </>}
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Coins size={18} />Дивиденти</h2>
          <p className="mt-1 text-sm text-slate-600">Разпределя се от неразпределената печалба (сметка 122), сега {money(d.retained)}. За физически лица фирмата удържа 5% данък и го внася до края на месеца след тримесечието.</p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {d.divs.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0"><span className="block truncate">{x.name}</span><span className="text-xs text-slate-500">{shortDate(x.date)} · бруто {money(x.gross)} · данък {money(x.tax)}</span></span><span className="flex items-center gap-2 tabular-nums">{money(x.gross - x.tax)}<RowMenu label="Действия" actions={[
              { label: "Изплати от банката", href: "/bank/new", icon: "pay" },
              ...(x.tax > 0 ? [{ label: "Платежно за данъка (5%)", href: `/taxes/payment-order?what=divtax&y=${y}`, icon: "doc" as const }] : []),
              { label: "Изтрий", action: deleteDividend, fields: { id: x.id, year: y }, danger: true, confirm: "Решението и записът му ще се изтрият." },
            ]} /></span></li>)}
          </ul>
          {divTax > 0 && <p className="mt-2 text-sm">Удържан данък за внасяне: <b>{money(divTax)}</b>. Декларира се с декларация по чл. 55 ЗДДФЛ.</p>}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-emerald-700">Разпредели дивидент</summary>
            <form action={addDividend} className="mt-3 grid grid-cols-2 gap-3">
              <label className="col-span-2 text-sm">Получател<input name="name" required className={input + " mt-1"} /></label>
              <label className="text-sm">ЕГН / ЕИК<input name="egn" className={input + " mt-1"} /></label>
              <label className="text-sm">Вид<select name="kind" className={input + " mt-1"}>{Object.entries(DIV_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label} ({v.rate}%)</option>)}</select></label>
              <label className="text-sm">Дата на решението<DateInput name="date" required defaultValue={y === NOW.year ? NOW.date : `${y}-06-30`} className={input + " mt-1"} /></label>
              <label className="text-sm">Бруто сума, €<input name="gross" inputMode="decimal" required className={input + " mt-1"} /></label>
              <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Запиши решението</button>
            </form>
            <p className="mt-2 text-xs text-slate-500">Изплащането става от „<Go href="/bank/new?other=493">Банка</Go>“ с основание „Изплащане на дивидент“, а данъкът с „<Go href="/bank/new?other=4545">Данък върху дивиденти</Go>“.</p>
          </details>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Landmark size={18} />Резултат за {d.py} и салда за {y}</h2>
          {!d.priorClosed ? <p className="mt-2 text-sm text-slate-600">Годината {d.py} още не е приключена. <Link href={`/yearend?y=${d.py}`} className="font-semibold text-emerald-700 underline">Към годишното приключване</Link></p>
            : d.allocated ? <>
              <p className="mt-2 text-sm text-emerald-800">Резултатът за {d.py} е разпределен. Неразпределена печалба: {money(d.retained)}{d.loss ? `, непокрита загуба: ${money(d.loss)}` : ""}.</p>
              <div className="mt-3"><ConfirmDelete action={undoAllocate} fields={{ year: y }} label="Отмени разпределението" warning="Записът ще бъде изтрит." /></div>
            </> : <>
              <p className="mt-2 text-sm text-slate-600">{d.r123 >= 0 ? `Печалба след данъци ${money(d.r123)}. С решение на собственика тя става неразпределена печалба (сметка 122), от която може да се изплащат дивиденти.` : `Загуба ${money(-d.r123)}. Тя се прехвърля като непокрита загуба (сметка 121).`}</p>
              <form action={allocateResult} className="mt-3 grid grid-cols-2 gap-3">
                {yearInput}
                {d.r123 > 0 && <label className="text-sm">Към законови резерви, %<input name="reserve_pct" type="number" min={0} max={100} defaultValue={0} className={input + " mt-1"} /></label>}
                <label className="text-sm">Дата на решението<DateInput name="date" defaultValue={`${y}-06-30` < NOW.date ? `${y}-06-30` : NOW.date} className={input + " mt-1"} /></label>
                <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Разпредели резултата</button>
              </form>
              <p className="mt-2 text-xs text-slate-500">Акционерните дружества отделят поне 10% в законови резерви. За ООД и ЕООД обикновено е 0%, освен ако дружественият договор не казва друго.</p>
            </>}
          <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-600">Салдата на активите, пасивите и капитала се пренасят автоматично. Вижте ги в <Link href={`/ledger?to=${d.py}-12-31`} className="font-semibold text-emerald-700 underline">оборотната ведомост към 31.12.{d.py}</Link>.</p>
        </Card>
      </div>
      <div className="mt-6">
        <Explain title="Какво трябва да знам">
          Данъкът върху разходите е отделен от корпоративния данък и не намалява печалбата за данъчни цели. Авансовите вноски са предплащане на корпоративния данък за текущата година. Дивидентите могат да се изплащат само от печалба, за която има решение на собственика. Сумите и праговете са по действащите закони и трябва да се проверят от счетоводител.
        </Explain>
      </div>
    </>
  );
}
