import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { CheckCircle2, Download, FileWarning, Lock } from "lucide-react";
import { Badge, Card, Explain, PageHeader, cx } from "@/components/ui";
import { thresholdState, VAT_THRESHOLD } from "@/lib/vat-threshold";
import { vatMonth, vatPeriods } from "@/lib/vat";
import { NOW, getCompany, monthlyTurnover } from "@/lib/queries";
import { daysLabel, daysLeft, longDate, money, monthName, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import { closeVatMonth, payVat } from "@/lib/actions";
import { reopenVat } from "@/lib/edit-actions";
import Notice from "@/components/Notice";
import ReasonForm from "@/components/ReasonForm";
import FileCheck from "@/components/FileCheck";
import { buildVatFiles } from "@/lib/nap-vat-build";
import { declDiff, vatFilings } from "@/lib/vat-filings";
import { db } from "@/lib/db";
import RowMenu from "@/components/RowMenu";
import DateInput from "@/components/DateInput";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

const CELLS: [string, string][] = [
  ["01-01", "Продажби общо, без ДДС"],
  ["01-11", "Продажби с ДДС 20%"],
  ["01-21", "ДДС 20% по продажбите"],
  ["01-12", "Покупки от ЕС със самоначисляване (протоколи)"],
  ["01-22", "ДДС по протоколите за самоначисляване"],
  ["01-13", "Продажби с ДДС 9%"],
  ["01-24", "ДДС 9% по продажбите"],
  ["01-14", "Износ извън ЕС (0%)"],
  ["01-15", "Продажби на стоки в ЕС (0%)"],
  ["01-16", "Други доставки с 0%"],
  ["01-19", "Продажби, освободени от ДДС"],
  ["01-20", "Начислен ДДС общо"],
  ["01-30", "Покупки без право на приспадане"],
  ["01-31", "Покупки с право на приспадане, без ДДС"],
  ["01-41", "ДДС по покупките, който приспадате"],
  ["01-32", "Покупки с частичен данъчен кредит, без ДДС"],
  ["01-42", "ДДС по покупките с частичен кредит"],
  ["01-43", "Годишна корекция по чл. 73, ал. 8"],
  ["01-40", "Приспадате общо"],
  ["01-50", "ДДС за внасяне"],
  ["01-60", "ДДС за възстановяване"],
];
const TABS = [["decl", "Декларация"], ["sales", "Продажби"], ["purchases", "Покупки"], ["vies", "VIES"]] as const;
const label = (y: number, m: number) => `${monthName(m - 1)} ${y}`;

export default async function Vat({ searchParams }: { searchParams: Promise<{ p?: string; tab?: string; closed?: string; paid?: string; err?: string; reopened?: string }> }) {
  const sp = await searchParams;
  const company = await getCompany();
  if (!company.vat_registered) return <NotRegistered />;
  const periods = await vatPeriods();
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  if (!periods.some((p) => p.y === y && p.m === m)) periods.unshift({ y, m, closed: false });
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "decl";
  const v = await vatMonth(y, m, NOW.date);
  const left = Math.max(0, v.payable - v.paid);
  const pkey = `${y}-${String(m).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const pg = await db();
  const filings = await vatFilings(pg, y, m);
  const current = v.closed ? filings.at(-1) : undefined;
  const prevFiling = v.closed ? filings.at(-2) : filings.at(-1);
  const diff = current && prevFiling ? declDiff(prevFiling.totals, current.totals, Object.fromEntries(CELLS)) : null;
  // заплатите за месеца се осчетоводяват с последния ден: ако не са одобрени, заключването ще ги спре
  const payrollPending = (await pg.query("select 1 from employees where start_date <= $1 and (end_date is null or end_date >= $2) limit 1", [lastDay, `${pkey}-01`])).rows.length > 0
    && !(await pg.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m])).rows.length;
  const check = v.monthEnded || v.sales.length || v.purchases.length ? (await buildVatFiles(pg, y, m, NOW.date)).issues : null;
  const lockedUntil = (await pg.query<{ d: string | null }>("select to_char(locked_until, 'YYYY-MM-DD') d from settings where id=1")).rows[0]?.d ?? null;

  const steps = [
    { done: v.monthEnded, label: "Край на месеца", hint: v.monthEnded ? "" : `на ${shortDate(lastDay)}` },
    { done: v.closed, label: "Приключи", hint: "суми по сметки" },
    { done: false, label: "Подаване в НАП", hint: "проверете отделно" },
    { done: v.payable === 0 || left === 0, label: "Плащане", hint: `до ${shortDate(v.dueDate)}` },
  ];

  return (
    <>
      <PageHeader title="ДДС" subtitle="Колко ДДС дължите всеки месец и какво се подава в НАП" action={<div className="flex flex-wrap gap-2"><ExcelLink r="vat" params={{ p: `${y}-${String(m).padStart(2, "0")}` }} label="Дневници в Excel" /><Link href={`/taxes/payment-order?what=vat&y=${y}&m=${m}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Платежно към НАП</Link></div>} />

      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {periods.map((p) => {
          const k = `${p.y}-${String(p.m).padStart(2, "0")}`;
          return (
            <Link key={k} href={`/vat?p=${k}&tab=${tab}`} className={cx("flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium ring-1 transition",
              k === pkey ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>
              <span className={cx("h-2 w-2 rounded-full", p.closed ? "bg-emerald-500" : "bg-amber-400")} />{label(p.y, p.m)}
            </Link>
          );
        })}
      </div>

      <Notice err={sp.err} ok={sp.reopened && "Месецът е отворен отново. Може да поправите фактурите и да го приключите пак. Тогава ще видите какво се е променило спрямо подадената декларация."} />
      {(sp.closed || sp.paid) && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100">
          <CheckCircle2 size={18} />{sp.paid ? "Плащането е записано в банката и в счетоводството." : `Месецът е приключен. Сумите са прехвърлени по сметка 4539.${lockedUntil && lockedUntil >= lastDay ? ` Счетоводството е заключено до ${shortDate(lockedUntil)}.` : ""}`}
        </div>
      )}

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="relative overflow-hidden p-5 md:p-6">
          <span className={cx("absolute inset-x-0 top-0 h-1 bg-gradient-to-r", v.refundable ? "from-emerald-400 to-teal-400" : "from-rose-400 to-pink-400")} />
          <p className="text-sm text-slate-600">{v.refundable ? `За ${label(y, m).toLowerCase()} държавата ви дължи` : `За ${label(y, m).toLowerCase()} дължите`}</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <p className="text-3xl font-semibold tabular-nums">{money(v.refundable || v.payable)}</p>
            {v.payable > 0 && (left === 0 ? <Badge tone="green">Платено</Badge> : <Badge tone={daysLeft(v.dueDate) < 0 ? "red" : "amber"}>Срок {longDate(v.dueDate)} · {daysLabel(daysLeft(v.dueDate))}</Badge>)}
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Начислили сте <b className="tabular-nums">{money(v.decl["01-20"])}</b> ДДС на клиентите и сте платили <b className="tabular-nums">{money(v.decl["01-41"])}</b> ДДС на доставчиците. {v.refundable ? "Разликата се приспада в следващите месеци." : "Разликата се внася в НАП."}
          </p>

          <ol className="mt-5 grid grid-cols-4 gap-2">
            {steps.map((s, i) => (
              <li key={i} className="min-w-0">
                <span className={cx("mb-1.5 block h-1.5 rounded-full", s.done ? "bg-emerald-500" : "bg-slate-200")} />
                <p className={cx("text-xs font-medium leading-tight sm:text-sm", s.done ? "text-slate-900" : "text-slate-500")}>{s.label}</p>
                {s.hint && <p className="hidden text-xs text-slate-500 sm:block">{s.hint}</p>}
              </li>
            ))}
          </ol>

          <div className="mt-5 border-t border-slate-100 pt-5">
            {!v.monthEnded ? (
              <p className="flex items-start gap-2 text-sm text-slate-600"><Lock size={16} className="mt-0.5 shrink-0" />Месецът още не е свършил. До {shortDate(lastDay)} може да въвеждате фактури, после натиснете „Приключи“.</p>
            ) : !v.closed ? (
              <form action={closeVatMonth} className="space-y-3">
                <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
                {prevFiling && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-100">Месецът е отворен за поправка{prevFiling.reopen_reason ? ` (${prevFiling.reopen_reason})` : ""}. След като приключите, това ще е {prevFiling.version + 1}-ва версия на декларацията и ще видите какво се е променило.</p>}
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" name="lock" defaultChecked={!payrollPending} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                  <span>Заключи счетоводството до {shortDate(lastDay)}. Никой няма да може да записва, променя или трие документи с дата до тогава. Така подадените данни не се разминават със счетоводството.{payrollPending && <b className="block text-amber-800">Заплатите за месеца още не са одобрени. Одобрете ги преди да заключите.</b>}</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"><Lock size={18} />Приключи {label(y, m).toLowerCase()}</button>
                  <span className="text-sm text-slate-500">След това фактурите за месеца не трябва да се променят.</span>
                </div>
              </form>
            ) : left > 0 ? (
              <form action={payVat} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
                <div><label className="mb-1.5 block text-sm font-medium">Платена сума, EUR</label><input name="amount" defaultValue={(left / 100).toFixed(2)} inputMode="decimal" className={input} /></div>
                <div><label className="mb-1.5 block text-sm font-medium">Дата на плащане</label><DateInput name="date" defaultValue={NOW.date} className={input} /></div>
                <button className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700">Отбележи като платено</button>
              </form>
            ) : (
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><CheckCircle2 size={18} />Месецът е приключен{v.payable ? " и платен" : ""}. Нищо не остава.</p>
            )}
            {v.closed && v.paid === 0 && <div className="mt-4"><ReasonForm action={reopenVat} fields={{ year: y, month: m }} id="reopen" icon="undo" label="Отвори месеца за поправка" confirm="Отвори месеца"
              title={`Поправка на ${label(y, m).toLowerCase()}`} placeholder="напр. пропусната фактура от доставчик"
              text={NOW.date > v.dueDate
                ? "Срокът за подаване е минал. Ако декларацията вече е подадена в НАП, поправката обикновено се прави с кредитно или дебитно известие в текущия месец, а не с нова декларация за стария. Попитайте счетоводител преди да продължите. Приключването и заключването ще се отменят, а старата версия остава в историята."
                : "До срока (14-о число) може да подадете декларацията отново, ако вече сте я подали. Приключването и заключването ще се отменят, а старата версия остава в историята."} /></div>}
            {current && current.version > 1 && (
              <div className="mt-5 rounded-xl bg-sky-50 p-4 text-sm text-sky-950 ring-1 ring-sky-100">
                <p className="font-semibold">Коригирана декларация: {current.version}-ва версия</p>
                {diff === null ? <p className="mt-1">Няма запазени суми от предишната версия за сравнение.</p> : diff.length === 0 ? <p className="mt-1">Сумите не са се променили спрямо предишната версия.</p> : (
                  <div className="mt-2 overflow-x-auto"><table className="w-full text-left"><thead className="text-xs text-sky-800"><tr><th className="py-1 pr-3 font-medium">Клетка</th><th className="py-1 pr-3 text-right font-medium">Беше</th><th className="py-1 pr-3 text-right font-medium">Стана</th><th className="py-1 text-right font-medium">Разлика</th></tr></thead>
                    <tbody>{diff.map((d) => <tr key={d.key} className="border-t border-sky-100"><td className="py-1 pr-3">{d.key} · {d.label}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.before)}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.after)}</td><td className="py-1 text-right font-medium tabular-nums">{money(d.after - d.before)}</td></tr>)}</tbody></table></div>
                )}
                <p className="mt-2">Подайте в НАП файловете от тази версия.</p>
              </div>
            )}
            {filings.length > 1 && (
              <details className="mt-4 text-sm text-slate-600"><summary className="cursor-pointer font-medium text-slate-700">История на декларацията ({filings.length} версии)</summary>
                <ol className="mt-2 space-y-1">{filings.map((f) => <li key={f.id}>{f.version}-ва версия · приключена {shortDate(f.closed_at.slice(0, 10))}{f.reopened_at ? ` · отворена отново ${shortDate(f.reopened_at.slice(0, 10))}${f.reopen_reason ? ` (${f.reopen_reason})` : ""}` : " · текуща"}</li>)}</ol>
              </details>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Explain title="Как се плаща">
            По сметката на НАП за ДДС, с код за вид плащане 110000. Ако качите извлечението от банката, програмата сама ще разпознае плащането.
          </Explain>
          <Explain title="Ако закъснеете">
            Глоба за неподадена декларация и лихва за всеки ден закъснение на плащането. Затова програмата ви напомня на началния екран.
          </Explain>
        </div>
      </div>

      {v.cashRegime && <p className="mb-4 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-100">Фирмата прилага касова отчетност (чл. 151а ЗДДС): фактурите за доставки в страната влизат в дневниците в месеца, в който са платени, и само за платената част.</p>}
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/vat/protocols" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Лични нужди, брак и липси (протоколи)</Link>
        <Link href="/vat/fiscal" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Отчети от касов апарат</Link>
        <Link href="/vat/import" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Внос (митнически декларации)</Link>
        <Link href="/vat/settings" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Касова отчетност и коефициент по чл. 73</Link>
      </div>
      <Card className="mb-4 p-4 md:p-5">
        <p className="font-semibold">Файлове за НАП</p>
        <p className="mt-1 text-sm text-slate-600">Подготвени файлове за справка-декларация и дневници. Проверете ги с актуалната програма на НАП и със счетоводител преди подаване.{v.vies.length > 0 && " Включена е справка за отчетените вътреобщностни доставки на стоки."}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <a href={`/vat/files?y=${y}&m=${m}&f=zip`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700"><Download size={16} />Всички файлове (ZIP)</a>
          {(["deklar", "prodagbi", "pokupki", ...(v.vies.length ? ["vies"] : [])] as const).map((f) => <a key={f} href={`/vat/files?y=${y}&m=${m}&f=${f}`} className="inline-flex h-10 items-center rounded-xl bg-white px-3.5 font-medium ring-1 ring-slate-200 hover:bg-slate-50">{f.toUpperCase()}.TXT</a>)}
        </div>
        {check && <FileCheck issues={check} what="файловете за месеца" />}
        <p className="mt-2 text-xs text-amber-800">Вътрешната проверка не замества проверката с програмата на НАП. Някои клетки на декларацията са попълнени по допускания; преглеждайте ги за всеки период.</p>
      </Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/60 p-1">
          {TABS.map(([k, l]) => (
            <Link key={k} href={`/vat?p=${pkey}&tab=${k}`} className={cx("rounded-lg px-3 py-2 text-sm font-medium transition sm:px-4", tab === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</Link>
          ))}
        </div>
        <a href={`/vat/export?p=${pkey}&f=${tab}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Изтегли (Excel)</a>
      </div>

      {tab === "decl" && (
        <Card className="divide-y divide-slate-100">
          {CELLS.filter(([code]) => !["01-32", "01-42", "01-43"].includes(code) || v.decl[code]).map(([code, text]) => {
            const big = code === "01-50" || code === "01-60" || code === "01-20" || code === "01-40";
            return (
              <div key={code} className={cx("flex items-center gap-3 px-4 py-3 md:px-5", big && "bg-slate-50/70")}>
                <span className="w-12 shrink-0 font-mono text-xs text-slate-400">{code.slice(3)}</span>
                <span className={cx("flex-1 text-sm", big ? "font-semibold" : "text-slate-700")}>{text}</span>
                <span className={cx("tabular-nums", big ? "font-semibold" : "text-slate-700")}>{money(v.decl[code])}</span>
              </div>
            );
          })}
        </Card>
      )}

      {tab === "sales" && <Journal rows={v.sales.map((r) => ({ ...r, base: r.c10, vat: r.c20, note: [r.annulled && "анулиран, без суми", r.docType === "03" && "кредитно известие", r.docType === "02" && "дебитно известие", r.docType === "81" && "отчет от касов апарат", r.docType === "09" && (r.link ? (r.c23 ? "протокол, лични нужди" : "протокол, чл. 79") : "протокол, самоначисляване"), r.c15 && "ВОД 0%", r.c14 && "износ 0%", r.c16 && "0%", r.c13 && "9%", r.c19 && "освободена", r.c11 && "20%"].filter(Boolean).join(" · ") }))} empty="Няма издадени фактури за месеца." />}
      {tab === "purchases" && <Journal rows={v.purchases.map((r) => ({ ...r, base: r.c30 + r.c31 + r.c32, vat: r.c41 + r.c42, note: [r.docType === "03" && "кредитно известие", r.docType === "02" && "дебитно известие", r.docType === "09" && "протокол", r.docType === "07" && "внос (митническа декларация)", r.cash && "платена част (касова отчетност)", r.c42 ? `частичен кредит, коеф. ${v.coef.toFixed(2).replace(".", ",")}` : r.c41 ? "с право на приспадане" : "без ДДС"].filter(Boolean).join(" · ") }))} empty="Няма получени фактури за месеца." />}
      {tab === "vies" && (v.vies.length ? (
        <Card className="divide-y divide-slate-100">
          {v.vies.map((r) => (
            <div key={r.vin} className="flex items-center gap-3 p-4 md:px-5">
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.name}</p><p className="font-mono text-sm text-slate-500">{r.vin}</p></div>
              <p className="font-semibold tabular-nums">{money(r.base)}</p>
            </div>
          ))}
        </Card>
      ) : <Card className="p-5 text-sm text-slate-600">Няма отчетени вътреобщностни доставки на стоки за този месец. Проверете отделно дали други сделки изискват VIES декларация.</Card>)}

      <div className="mt-6 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100">
        <FileWarning size={18} className="mt-0.5 shrink-0" />
        <p>Файловете и отчетите са помощни и не се подават автоматично. Проверете съдържанието, включително VIES и пренасянето на данъчен кредит, преди подаване.</p>
      </div>
    </>
  );
}

function Journal({ rows, empty }: { rows: { seq: number; invoiceId: number; link?: string; number: string; date: string; partyName: string; partyId: string; description: string; base: number; vat: number; note: string }[]; empty: string }) {
  if (!rows.length) return <Card className="p-5 text-sm text-slate-600">{empty}</Card>;
  return (
    <Card className="divide-y divide-slate-100">
      {rows.map((r) => (
        <div key={r.seq} className="flex items-center gap-2 pr-3 hover:bg-slate-50 md:pr-4">
        <Link href={r.link ?? `/invoices/${r.invoiceId}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
          <span className="w-6 shrink-0 text-sm tabular-nums text-slate-400">{r.seq}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.partyName}</p>
            <p className="break-words text-sm text-slate-500">№ {r.number} · {shortDate(r.date)} · {r.note}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold tabular-nums">{money(r.base)}</p>
            <p className="text-sm tabular-nums text-slate-500">ДДС {money(r.vat)}</p>
          </div>
        </Link>
        {r.link ? <RowMenu label={`Действия за ${r.number}`} slots={1} actions={[{ label: r.link.startsWith("/vat/fiscal") ? "Отвори отчета" : "Отвори протокола", href: r.link, icon: "view", primary: true }]} /> : <RowMenu label={`Действия за ${r.number}`} slots={1} actions={[
          { label: "Отвори документа", href: `/invoices/${r.invoiceId}`, icon: "view", primary: true },
          { label: "Печат", href: `/invoices/${r.invoiceId}/print`, icon: "print" },
          { label: "Редактирай", href: `/invoices/${r.invoiceId}/edit`, icon: "edit" },
          { label: "Кредитно известие", href: `/invoices/${r.invoiceId}/note?type=credit`, icon: "credit" },
          { label: "Дебитно известие", href: `/invoices/${r.invoiceId}/note?type=debit`, icon: "debit" },
        ]} />}
        </div>
      ))}
    </Card>
  );
}

async function NotRegistered() {
  const th = thresholdState(await monthlyTurnover(), NOW.date);
  return (
    <>
      <PageHeader title="ДДС" subtitle="Фирмата не е регистрирана по ДДС" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="space-y-3 p-5 text-sm text-slate-700 md:p-6">
          <p className="text-base font-semibold text-slate-900">Няма дневници и декларация по ДДС</p>
          <p>Във „<Go href="/settings">Данни за фирмата</Go>“ е отбелязано, че фирмата не е регистрирана по ДДС. Затова издадените фактури са без ДДС и на тях пише „Основание: чл. 113, ал. 9 ЗДДС“. ДДС по получените фактури е част от разхода и не се приспада.</p>
          <div className={cx("rounded-xl p-4 ring-1", th.level === "over" ? "bg-rose-50 ring-rose-100" : th.level === "near" ? "bg-amber-50 ring-amber-100" : "bg-slate-50 ring-slate-200")}>
            <p className="font-semibold">Оборот за последните 12 месеца: {money(th.turnover)} от {money(VAT_THRESHOLD)}</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className={cx("h-full", th.level === "over" ? "bg-rose-500" : th.level === "near" ? "bg-amber-400" : "bg-emerald-500")} style={{ width: `${Math.min(100, Math.round(th.share * 100))}%` }} /></div>
            <p className="mt-2 text-xs text-slate-600">{th.level === "over" ? `Прагът е надхвърлен${th.exceededMonth ? ` през ${th.exceededMonth.split("-").reverse().join(".")}` : ""}. Подайте заявление за регистрация най-късно до ${th.deadline?.split("-").reverse().join(".")}.` : th.level === "near" ? "Наближавате прага. Подгответе регистрацията и проверявайте оборота всеки месец." : "Засега сте под прага. Сметката включва облагаемите продажби без освободените."} ЗА ПРОВЕРКА от счетоводител.</p>
          </div>
          <p>Не подавате месечна справка-декларация и дневници в НАП и не плащате ДДС до 14-о число.</p>
          <p><b>Кога става задължително.</b> Ако оборотът ви за последните 12 месеца надхвърли 51 130 € (100 000 лв.), трябва да подадете заявление за регистрация до 7 дни. Покупка на услуги от фирма в ЕС също може да ви задължи да се регистрирате.</p>
          <Link href="/settings" className="inline-flex h-11 items-center rounded-xl bg-white px-4 font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Към данните за фирмата</Link>
        </Card>
        <Explain title="Ако се регистрирате">Отбележете „регистрирана по ДДС“ и въведете ДДС номера в данните за фирмата. От тогава програмата ще начислява ДДС и ще прави дневниците и декларацията всеки месец.</Explain>
      </div>
    </>
  );
}
