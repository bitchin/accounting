import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { CheckCircle2, Download, FileWarning, Lock } from "lucide-react";
import { Badge, Card, Explain, PageHeader, cx } from "@/components/ui";
import { vatMonth, vatPeriods } from "@/lib/vat";
import { NOW, getCompany } from "@/lib/queries";
import { daysLabel, daysLeft, longDate, money, monthName, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import { closeVatMonth, payVat } from "@/lib/actions";
import { reopenVat } from "@/lib/edit-actions";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import RowMenu from "@/components/RowMenu";
import DateInput from "@/components/DateInput";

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

  const steps = [
    { done: v.monthEnded, label: "Край на месеца", hint: v.monthEnded ? "" : `на ${shortDate(lastDay)}` },
    { done: v.closed, label: "Приключи", hint: "суми по сметки" },
    { done: v.closed, label: "Декларация", hint: `до ${shortDate(v.dueDate)}` },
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

      <Notice err={sp.err} ok={sp.reopened && "Месецът е отворен отново. Може да поправите фактурите и да го приключите пак."} />
      {(sp.closed || sp.paid) && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100">
          <CheckCircle2 size={18} />{sp.paid ? "Плащането е записано в банката и в счетоводството." : "Месецът е приключен. Сумите са прехвърлени по сметка 4539."}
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
              <form action={closeVatMonth} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
                <button className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"><Lock size={18} />Приключи {label(y, m).toLowerCase()}</button>
                <span className="text-sm text-slate-500">След това фактурите за месеца не трябва да се променят.</span>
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
            {v.closed && v.paid === 0 && <div className="mt-4"><ConfirmDelete action={reopenVat} fields={{ year: y, month: m }} label="Отвори месеца отново" warning="Приключването ще се отмени." /></div>}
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
        <Link href="/vat/import" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Внос (митнически декларации)</Link>
        <Link href="/vat/settings" className="rounded-xl bg-white px-3.5 py-2 font-medium ring-1 ring-slate-200 hover:bg-slate-50">Касова отчетност и коефициент по чл. 73</Link>
      </div>
      <Card className="mb-4 p-4 md:p-5">
        <p className="font-semibold">Файлове за НАП</p>
        <p className="mt-1 text-sm text-slate-600">Справка-декларацията и дневниците във формата на НАП (Приложение № 12 ППЗДДС). Качват се в портала на НАП: „Подаване на справка-декларация по ЗДДС“, с електронен подпис или ПИК.{v.vies.length > 0 && " Има вътреобщностни доставки, затова е включена и VIES декларация."}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <a href={`/vat/files?y=${y}&m=${m}&f=zip`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700"><Download size={16} />Всички файлове (ZIP)</a>
          {(["deklar", "prodagbi", "pokupki", ...(v.vies.length ? ["vies"] : [])] as const).map((f) => <a key={f} href={`/vat/files?y=${y}&m=${m}&f=${f}`} className="inline-flex h-10 items-center rounded-xl bg-white px-3.5 font-medium ring-1 ring-slate-200 hover:bg-slate-50">{f.toUpperCase()}.TXT</a>)}
        </div>
        <p className="mt-2 text-xs text-amber-800">Преди първото подаване проверете файловете с безплатната програма на НАП „Дневници по ЗДДС“. Форматът е сверен с публични описания, не с официалния текст.</p>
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

      {tab === "sales" && <Journal rows={v.sales.map((r) => ({ ...r, base: r.c10, vat: r.c20, note: [r.docType === "03" && "кредитно известие", r.docType === "02" && "дебитно известие", r.docType === "09" && "протокол, самоначисляване", r.c15 && "ВОД 0%", r.c14 && "износ 0%", r.c16 && "0%", r.c13 && "9%", r.c19 && "освободена", r.c11 && "20%"].filter(Boolean).join(" · ") }))} empty="Няма издадени фактури за месеца." />}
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
      ) : <Card className="p-5 text-sm text-slate-600">Няма продажби към фирми от ЕС този месец, затова VIES декларация не се подава.</Card>)}

      <div className="mt-6 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100">
        <FileWarning size={18} className="mt-0.5 shrink-0" />
        <p>Засега давате таблиците на счетоводителя, а той ги подава в НАП. Файловете за директно качване в портала на НАП (<span className="font-mono">DEKLAR.TXT</span>, <span className="font-mono">PRODAGBI.TXT</span>, <span className="font-mono">POKUPKI.TXT</span>, <span className="font-mono">VIES.TXT</span>) са следващата стъпка.</p>
      </div>
    </>
  );
}

function Journal({ rows, empty }: { rows: { seq: number; invoiceId: number; number: string; date: string; partyName: string; partyId: string; description: string; base: number; vat: number; note: string }[]; empty: string }) {
  if (!rows.length) return <Card className="p-5 text-sm text-slate-600">{empty}</Card>;
  return (
    <Card className="divide-y divide-slate-100">
      {rows.map((r) => (
        <div key={r.seq} className="flex items-center gap-2 pr-3 hover:bg-slate-50 md:pr-4">
        <Link href={`/invoices/${r.invoiceId}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
          <span className="w-6 shrink-0 text-sm tabular-nums text-slate-400">{r.seq}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.partyName}</p>
            <p className="truncate text-sm text-slate-500">№ {r.number} · {shortDate(r.date)} · {r.note}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold tabular-nums">{money(r.base)}</p>
            <p className="text-sm tabular-nums text-slate-500">ДДС {money(r.vat)}</p>
          </div>
        </Link>
        <RowMenu label={`Действия за ${r.number}`} slots={1} actions={[
          { label: "Отвори документа", href: `/invoices/${r.invoiceId}`, icon: "view", primary: true },
          { label: "Печат", href: `/invoices/${r.invoiceId}/print`, icon: "print" },
          { label: "Редактирай", href: `/invoices/${r.invoiceId}/edit`, icon: "edit" },
          { label: "Кредитно известие", href: `/invoices/${r.invoiceId}/note?type=credit`, icon: "credit" },
          { label: "Дебитно известие", href: `/invoices/${r.invoiceId}/note?type=debit`, icon: "debit" },
        ]} />
        </div>
      ))}
    </Card>
  );
}

function NotRegistered() {
  return (
    <>
      <PageHeader title="ДДС" subtitle="Фирмата не е регистрирана по ДДС" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="space-y-3 p-5 text-sm text-slate-700 md:p-6">
          <p className="text-base font-semibold text-slate-900">Няма дневници и декларация по ДДС</p>
          <p>Във „Данни за фирмата“ е отбелязано, че фирмата не е регистрирана по ДДС. Затова издадените фактури са без ДДС и на тях пише „Основание: чл. 113, ал. 9 ЗДДС“. ДДС по получените фактури е част от разхода и не се приспада.</p>
          <p>Не подавате месечна справка-декларация и дневници в НАП и не плащате ДДС до 14-о число.</p>
          <p><b>Кога става задължително.</b> Ако оборотът ви за последните 12 месеца надхвърли 51 130 € (100 000 лв.), трябва да подадете заявление за регистрация до 7 дни. Покупка на услуги от фирма в ЕС също може да ви задължи да се регистрирате.</p>
          <Link href="/settings" className="inline-flex h-11 items-center rounded-xl bg-white px-4 font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Към данните за фирмата</Link>
        </Card>
        <Explain title="Ако се регистрирате">Отбележете „регистрирана по ДДС“ и въведете ДДС номера в данните за фирмата. От тогава програмата ще начислява ДДС и ще прави дневниците и декларацията всеки месец.</Explain>
      </div>
    </>
  );
}
