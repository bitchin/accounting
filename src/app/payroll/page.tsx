import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { CalendarDays, CheckCircle2, ChevronDown, FileText, Receipt } from "lucide-react";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import RowMenu from "@/components/RowMenu";
import { payrollMonth, NOW } from "@/lib/queries";
import { approvePayroll } from "@/lib/actions";
import { unapprovePayroll } from "@/lib/edit-actions";
import { deletePayItem, payAdvance, payPayrollAction } from "@/lib/hr-actions";
import { addPayItemExt } from "@/lib/payroll-ext-actions";
import { payItemTypes } from "@/lib/payroll-ext";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { avatar, initials } from "@/lib/people";
import { holidaysInMonth, ITEM_KINDS, MANAGEMENT_RATES, RATES } from "@/lib/payroll";
import { money, monthName, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import { db } from "@/lib/db";
import DateInput from "@/components/DateInput";
import MonthInput from "@/components/MonthInput";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

const key = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

async function monthsList() {
  const pg = await db();
  const { rows } = await pg.query<{ y: number; m: number; approved: boolean; paid: boolean }>("select year y, month m, approved_at is not null approved, paid_on is not null paid from payroll_runs");
  const out: { y: number; m: number; approved: boolean; paid: boolean }[] = [];
  // от 3 месеца назад до следващия месец
  for (let i = 3; i >= -1; i--) {
    const d = new Date(Date.UTC(NOW.year, NOW.month - 1 - i, 1));
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    const r = rows.find((x) => x.y === y && x.m === m);
    out.push({ y, m, approved: !!r?.approved, paid: !!r?.paid });
  }
  return out.reverse();
}

export default async function Payroll({ searchParams }: { searchParams: Promise<{ p?: string; ok?: string; err?: string; undone?: string; paid?: string; open?: string; ts?: string; group?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const [{ lines, items, approved, paidOn, legacy, saved, rates: yearRates }, months, types] = await Promise.all([payrollMonth(y, m), monthsList(), db().then((pg) => payItemTypes(pg))]);
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const pct = (x: number) => `${(x * 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",")}%`;
  const prevMonth = key(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
  const sum = (k: "net" | "payable" | "tax" | "empTotal" | "erTotal" | "cost") => lines.reduce((s, r) => s + r[k], 0);
  const toState = sum("tax") + sum("empTotal") + sum("erTotal");
  const mn = monthName(m - 1);
  const p = key(y, m);
  const hol = holidaysInMonth(y, m);
  const next = new Date(Date.UTC(y, m, 25)).toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title={`Заплати за ${mn}`} subtitle={`${lines[0]?.workdays ?? "—"} работни дни · изчислени от договорите, отпуските, болничните и празниците`}
        action={<div className="flex flex-wrap gap-2"><ExcelLink r="payroll" params={{ p }} /><Link href={`/payroll/reports?p=${p}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileText size={18} />Справки</Link><Link href={`/payroll/declarations?p=${p}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileText size={18} />Д1 и Д6</Link><Link href={`/payroll/timesheet?p=${p}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><CalendarDays size={18} />Табел</Link><Link href={`/payroll/payslips?p=${p}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Receipt size={18} />Банков файл и фишове</Link><Link href="/civil" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Граждански договори</Link></div>} />

      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {months.map((x) => (
          <Link key={key(x.y, x.m)} href={`/payroll?p=${key(x.y, x.m)}`} className={cx("flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium ring-1 transition",
            key(x.y, x.m) === p ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>
            <span className={cx("h-2 w-2 rounded-full", x.paid ? "bg-emerald-500" : x.approved ? "bg-sky-500" : "bg-amber-400")} />{monthName(x.m - 1)} {x.y}
          </Link>
        ))}
      </div>

      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 text-sm md:mx-0 md:flex-wrap md:px-0">
        {[[`/payroll/items?p=${p}`, "Видове начисления и групово въвеждане"], ["/payroll/staff", "Щатно разписание"], [`/payroll/self?p=${p}`, "Самоосигуряващи се"], [`/payroll/annual-tax?y=${m === 1 ? y - 1 : y}`, "Годишен данък (чл. 49)"], [`/payroll/rates?y=${y}`, "Ставки по години"]].map(([h, t]) => (
          <Link key={h} href={h} className="shrink-0 rounded-lg px-3 py-1.5 font-medium text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50">{t}</Link>
        ))}
      </div>

      {saved && <p className="mb-4 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">Ведомостта за месеца е одобрена и запазена. Промени по служителите или ставките вече не я променят. За корекция: отменете одобрението или въведете „корекция за минал месец“.</p>}
      {legacy && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Този месец е одобрен преди 28.11.2026 и е запазен както е осчетоводен тогава: ДОО за работодателя 10,52%, без отделни ставки за родени преди 1960 г. По сегашните ставки ДОО за работодателя е 10,92%. Нека счетоводител провери дали е нужна корекция.</p>}
      {!yearRates.verified && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Ставките за {y} г. още не са потвърдени от счетоводител. {yearRates.note ?? ""} <Link href={`/payroll/rates?y=${y}`} className="font-semibold underline">Прегледай ставките</Link></p>}
      {lines.some((l) => l.sick > 0 || (l.child ?? 0) > 0) && <p className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">Отделната здравна вноска е изчислена предварително само за поддържаните случаи по трудов договор през 2026 г. Не са обхванати всички основания, работни графици и години. Декларациите още не отразяват тази основа; счетоводител трябва да провери и коригира ведомостта и файловете преди подаване.</p>}
      <Notice err={sp.err} ok={(sp.undone && "Одобрението е отменено. Записите за месеца са премахнати и заплатите могат да се променят.") || (sp.paid && "Изплащането е записано в банката: заплатите към служителите и данъците към НАП.") || (sp.ts && `От табела са добавени ${sp.ts} доплащания за извънреден и нощен труд.`) || (sp.group && `Начислението е добавено на ${sp.group} служители.`)} />
      {(sp.ok || approved) && !sp.paid && <div className="mb-5 flex gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-100"><CheckCircle2 size={20} className="shrink-0 text-emerald-600" />Заплатите за {mn} са одобрени и осчетоводени.{paidOn ? ` Изплатени на ${shortDate(paidOn)}.` : " Остава да ги изплатите."}</div>}
      {hol.length > 0 && <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-600"><CalendarDays size={16} />Празници: {hol.map(([d, n]) => `${Number(d.slice(8))}-и (${n})`).join(", ")}</p>}

      {lines.length === 0 ? <Card className="p-5 text-sm text-slate-600">Няма служители на договор през този месец.</Card> : <>
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile tone="violet" label="Превеждате на служителите" value={money(sum("payable"))} hint={sum("net") !== sum("payable") ? "след авансите и удръжките" : "обикновено до края на месеца"} href={`/payroll/payslips?p=${p}`} />
        <StatTile tone="rose" label="Плащате на държавата" value={money(toState)} hint={`данък и осигуровки до ${shortDate(next)}`} href={`/payroll/declarations?p=${p}`} />
        <StatTile tone="indigo" label="Общо струва на фирмата" value={money(sum("cost"))} hint={`${lines.length} ${lines.length === 1 ? "човек" : "души"}${lines.some((l) => l.contractType === "management") ? ", вкл. по договор за управление" : ""}`} href={`/payroll/reports?p=${p}`} />
      </div>

      <Card className="mb-6 divide-y divide-slate-100">
        {lines.map((l) => {
          const mine = items.filter((i) => i.employee_id === l.id);
          return (
          <div key={l.id} className="relative">
          <div className="absolute right-12 top-4 z-10 md:right-14">
            <RowMenu label={`Действия за ${l.name}`} slots={1} actions={[
              { label: "Фиш за заплата", href: `/payroll/slip?p=${p}&e=${l.id}`, icon: "wallet", primary: true },
              ...(!approved ? [{ label: "Добави бонус, удръжка или аванс", href: `/payroll?p=${p}&open=${l.id}`, icon: "debit" as const }] : []),
              { label: "Часове в табела", href: `/payroll/timesheet?p=${p}#e${l.id}`, icon: "leave" },
              { label: "Отпуск или болничен", href: `/employees/${l.id}#leaves`, icon: "sick" },
              { label: "Служителят", href: `/employees/${l.id}`, icon: "view" },
              { label: "Редактирай договора", href: `/employees/${l.id}/edit`, icon: "edit" },
              { label: "Фишове по имейл", href: `/payroll/payslips?p=${p}`, icon: "mail" },
            ]} />
          </div>
          <details className="group" open={sp.open === String(l.id)}>
            <summary className="flex cursor-pointer list-none items-center gap-3 p-4 pr-24 md:px-5 md:pr-28 lg:pr-36">
              <div className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-semibold", avatar(l.id))}>{initials(l.name)}</div>
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{l.name}</p><p className="break-words text-sm text-slate-500">{l.note}</p>{l.warn && <p className="text-sm font-medium text-rose-700">{l.warn}</p>}</div>
              <div className="text-right"><p className="font-semibold tabular-nums">{money(l.payable)}</p><p className="text-xs text-slate-500">по сметка</p></div>
              <ChevronDown size={18} className="text-slate-400 transition group-open:rotate-180" />
            </summary>
            <div className="px-4 pb-5 md:px-5">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-medium text-slate-700">Как се получи сумата</p>
                <Link href={`/payroll/slip?p=${p}&e=${l.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"><Receipt size={16} />Фиш за заплата</Link>
              </div>
              <div className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm">
                <L label="Заплата по договор" v={l.contract} />
                {l.classAmt > 0 && <L label={`Класа за стаж (${l.classYears} г. × ${String(l.classPct).replace(".", ",")}%)`} v={l.classAmt} />}
                {l.gross - l.bonus !== l.contract + l.classAmt && <L label="Корекция за неотработените дни" v={l.gross - l.bonus - l.contract - l.classAmt} />}
                {l.bonus > 0 && <L label="Бонуси, премии и други начисления" v={l.bonus} />}
                <div className="!mt-3 border-t border-slate-200 pt-2"><L label="Брутна заплата за месеца" v={l.gross} strong /></div>
                {l.notInsurable > 0 && <p className="text-xs text-slate-500">От тях без осигуровки: {money(l.notInsurable)}{l.notTaxable > 0 ? `, без данък: ${money(l.notTaxable)}` : ""}{l.corrections > 0 ? `. Корекциите за минал месец се осигуряват за онзи месец.` : ""}</p>}
                {l.leaveAdj > 0 && <p className="text-xs text-slate-500">Платеният отпуск е по средното възнаграждение от предишен месец ({money(l.leaveAvg)} на ден, чл. 177 КТ): +{money(l.leaveAdj)}.</p>}
                <L label={`Пенсия и общо осигуряване (${pct((l.rates ?? (l.contractType === "management" ? MANAGEMENT_RATES : RATES)).employee.doo)}${l.contractType === "management" ? ", без безработица" : ""})`} v={-l.empDoo} />
                {l.empDzpo > 0 ? <L label={`Втора пенсия (${pct((l.rates ?? RATES).employee.dzpo)})`} v={-l.empDzpo} /> : l.old && <p className="text-xs text-slate-500">Роден преди 1960 г.: без втора пенсия, по-висока вноска за пенсия.</p>}
                <L label={`Здравна осигуровка (${pct((l.rates ?? RATES).employee.zo)})`} v={-l.empZo} />
                <L label="Данък общ доход (10% от остатъка)" v={-(l.tax - l.taxAdj)} />
                {l.taxAdj !== 0 && <L label={l.taxAdj > 0 ? "Доудържан данък от годишното преизчисляване" : "Възстановен данък от годишното преизчисляване"} v={-l.taxAdj} />}
                {l.inKind > 0 && <L label="Дадено в натура (ваучери и др.)" v={-l.inKind} />}
                {l.sickEmployer > 0 && <L label="Болничен от фирмата (70%, не се облага)" v={l.sickEmployer} />}
                {l.deductions > 0 && <L label="Удръжки" v={-l.deductions} />}
                {l.advance > 0 && <L label="Аванс" v={-l.advance} />}
                <div className="!mt-3 border-t border-slate-200 pt-2"><L label="Получава по сметка" v={l.payable} strong /></div>
                {l.sick > 0 && <p className="!mt-3 text-xs text-slate-500">Болничен: {l.sick} работни дни; в изчислението {l.sick - l.sickNoi} са за сметка на фирмата, а {l.sickNoi} — извън нея. Правото на обезщетение се проверява отделно.</p>}
                <p className="!mt-2 text-xs text-slate-500">Отделно фирмата плаща и своите осигуровки: {money(l.erTotal)}.</p>
              </div>
              <div className="mt-4">
                <p className="mb-2 text-sm font-medium text-slate-700">Бонуси, удръжки и аванси</p>
                {mine.length === 0 && <p className="text-sm text-slate-500">Няма за този месец.</p>}
                <ul className="divide-y divide-slate-100 text-sm">
                  {mine.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>{i.tax_adj ? "Данък" : i.type_id ? typeName.get(i.type_id) ?? ITEM_KINDS[i.kind] : ITEM_KINDS[i.kind]}{i.note && i.note !== typeName.get(i.type_id ?? 0) ? ` · ${i.note}` : ""}{i.kind === "advance" ? (i.payment_id ? " · изплатен" : " · неизплатен") : ""}
                        {i.in_kind ? <span className="ml-1 text-xs text-slate-500">(в натура)</span> : i.taxable === false ? <span className="ml-1 text-xs text-slate-500">(необлагаемо)</span> : i.insurable === false ? <span className="ml-1 text-xs text-slate-500">(без осигуровки)</span> : null}</span>
                      <span className="flex items-center gap-1 tabular-nums">{i.tax_adj ? (i.amount > 0 ? "−" : "+") : i.kind === "bonus" ? "+" : "−"}{money(Math.abs(i.amount))}
                        {i.kind === "advance" && !i.payment_id && (
                          <form action={payAdvance} className="flex items-center gap-1"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="date" value={NOW.date} />
                            <button className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50">Изплати</button></form>
                        )}
                        {!approved && <ConfirmDelete small action={deletePayItem} fields={{ id: i.id! }} label="Изтрий" warning="Изтриване?" />}
                      </span>
                    </li>
                  ))}
                </ul>
                {!approved && (
                  <form action={addPayItemExt} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_120px_1fr_auto]">
                    <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} /><input type="hidden" name="employee_id" value={l.id} />
                    <select name="kind" className={input + " col-span-2 sm:col-span-1"}>
                      {Object.entries(ITEM_KINDS).map(([k, v]) => <option key={k} value={`kind:${k}`}>{v}</option>)}
                      {types.length > 0 && <optgroup label="Ваши видове">{types.map((t) => <option key={t.id} value={`type:${t.id}`}>{t.name}</option>)}</optgroup>}
                    </select>
                    <input name="amount" required inputMode="decimal" placeholder="Сума €" className={input} />
                    <input name="note" placeholder="Основание" className={input} />
                    <button className="col-span-2 h-12 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-1">Добави</button>
                    <details className="col-span-2 text-sm sm:col-span-4">
                      <summary className="cursor-pointer text-slate-600">Корекция за минал месец</summary>
                      <label className="mt-2 block text-slate-600">Начислението се изплаща сега, но е за месец<MonthInput name="for" max={prevMonth} className={input + " mt-1"} /></label>
                      <p className="mt-1 text-xs text-slate-500">Осигуровките се смятат за онзи месец и се плащат сега. След одобряване подайте коригираща Декларация 1 за онзи месец.</p>
                    </details>
                  </form>
                )}
              </div>
            </div>
          </details>
          </div>
        ); })}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="p-5">
          {!approved ? <>
            <h2 className="font-semibold">Одобрете заплатите</h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li className="flex gap-2"><CheckCircle2 size={18} className="shrink-0 text-emerald-600" />Записваме разходите за заплати и осигуровки в счетоводството</li>
              <li className="flex gap-2"><CheckCircle2 size={18} className="shrink-0 text-emerald-600" />Подготвяме справката за Декларация 1 и Декларация 6</li>
            </ul>
            <form action={approvePayroll}>
              <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
              <button className="mt-5 h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white transition hover:bg-emerald-700">Одобри заплатите за {mn}</button>
            </form>
          </> : !paidOn ? <>
            <h2 className="font-semibold">Изплатете</h2>
            <p className="mt-1 text-sm text-slate-600">След като преведете заплатите и данъците от банката, отбележете го тук.</p>
            <form action={payPayrollAction} className="mt-4 flex flex-wrap items-end gap-3">
              <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
              <label className="text-sm">Дата<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
              <button className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Отбележи като изплатени</button>
            </form>
            <div className="mt-4"><ConfirmDelete action={unapprovePayroll} fields={{ year: y, month: m }} label="Отмени одобрението" warning="Записите за месеца ще се премахнат." /></div>
          </> : <>
            <p className="flex items-center gap-2 font-semibold text-emerald-800"><CheckCircle2 size={18} />Одобрени и изплатени</p>
            <p className="mt-1 text-sm text-slate-600">Изплатени на {shortDate(paidOn)}. За промяна първо изтрийте плащанията в раздел <Go href="/bank">Банка</Go>.</p>
          </>}
        </Card>
        <Explain title="Защо има две плащания?">
          Заплатата на служителя се дели на две части. Той получава своята по банковата сметка. Данъкът и осигуровките отиват към държавата и му дават право на пенсия, болнични и лекар. Ставките са примерни и трябва да се проверят от счетоводител.
        </Explain>
      </div>
      </>}
    </>
  );
}

function L({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return <div className="flex justify-between gap-4"><span className={strong ? "font-semibold" : "text-slate-600"}>{label}</span><span className={cx("tabular-nums", strong && "font-semibold")}>{v < 0 ? "−" : ""}{money(Math.abs(v))}</span></div>;
}
