import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { BookOpen, FilePlus2, Scale, Wrench } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { NOW } from "@/lib/queries";
import { accounts, chronological, docLabel, DOC_TYPES, trialBalancePeriod } from "@/lib/ledger";
import { period, sourceHref } from "@/lib/ledger-links";
import { input } from "@/lib/styles";
import { accountHelp } from "@/lib/account-help";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteManual } from "@/lib/ledger-actions";
import { money } from "@/lib/format";
import PeriodFilter from "./PeriodFilter";

export const dynamic = "force-dynamic";

const tabs = [["tb", "Оборотна ведомост"], ["journal", "Хронологичен регистър"], ["chart", "Сметкоплан"]] as const;
const n = (c: number) => (c ? money(c) : "");
const dmy = (d: string) => d.split("-").reverse().join(".");

type SP = { tab?: string; from?: string; to?: string; type?: string; all?: string; deleted?: string };

export default async function Ledger({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = sp.tab ?? "tb";
  const { from, to } = period(sp, NOW.date);
  return (
    <>
      <PageHeader title="Счетоводство" subtitle="Режим за счетоводителя: сметки, двустранни записи и обороти"
        action={<div className="flex flex-wrap gap-2">
          {tab !== "chart" && <ExcelLink r={tab === "journal" ? "journal" : "trial"} params={{ from, to, doc: tab === "journal" ? sp.type : undefined }} />}
          <Link href="/ledger/tools" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Wrench size={18} />Инструменти</Link>
          <Link href="/ledger/opening" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Scale size={18} />Начални салда</Link>
          <Link href="/ledger/new" className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><FilePlus2 size={18} />Ръчно контиране</Link>
        </div>} />
      <Notice ok={sp.deleted && "Записът е изтрит."} />
      <div className="-mx-4 mb-5 overflow-x-auto px-4"><div className="inline-flex rounded-xl bg-slate-200/60 p-1">
        {tabs.map(([k, l]) => <Link key={k} href={`/ledger?tab=${k}`} className={cx("whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium", tab === k ? "bg-white shadow-sm" : "text-slate-600")}>{l}</Link>)}
      </div></div>
      {tab === "journal" ? <Journal from={from} to={to} type={sp.type} /> : tab === "chart" ? <Chart /> : <TB from={from} to={to} all={!!sp.all} />}
    </>
  );
}

async function TB({ from, to, all }: { from: string; to: string; all: boolean }) {
  const rows = (await trialBalancePeriod(from, to)).map((r) => ({ ...r, close: r.open + r.debit - r.credit }));
  const shown = all ? rows : rows.filter((r) => r.open || r.debit || r.credit);
  const sum = (f: (r: (typeof rows)[number]) => number) => shown.reduce((s, r) => s + f(r), 0);
  const od = sum((r) => Math.max(r.open, 0)), oc = sum((r) => Math.max(-r.open, 0));
  const td = sum((r) => r.debit), tc = sum((r) => r.credit);
  const cd = sum((r) => Math.max(r.close, 0)), cc = sum((r) => Math.max(-r.close, 0));
  const th = "px-3 py-3 text-right";
  return (
    <>
      <PeriodFilter from={from} to={to} hidden={{ tab: "tb", ...(all ? { all: "1" } : {}) }}>
        <Link href={`/ledger?tab=tb&from=${from}&to=${to}${all ? "" : "&all=1"}`} className="h-11 content-center text-sm text-slate-600 underline">{all ? "Само сметки с движение" : "Всички сметки"}</Link>
      </PeriodFilter>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] whitespace-nowrap text-sm">
          <thead>
            <tr className="text-center text-xs uppercase tracking-wide text-slate-500"><th colSpan={2} /><th colSpan={2} className="px-3 pt-3">Начално салдо</th><th colSpan={2} className="px-3 pt-3">Обороти</th><th colSpan={2} className="px-3 pt-3">Крайно салдо</th></tr>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-3">Сметка</th><th className="px-3 py-3">Име</th>
              <th className={th}>Дт</th><th className={th}>Кт</th><th className={th}>Дт</th><th className={th}>Кт</th><th className={th}>Дт</th><th className={th}>Кт</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {shown.map((r) => (
              <tr key={r.code} className="hover:bg-slate-50">
                <td className="px-3 py-2.5 font-mono font-semibold"><Link href={`/ledger/account/${encodeURIComponent(r.code)}?from=${from}&to=${to}`} className="text-emerald-700 hover:underline">{r.code}</Link></td>
                <td className="min-w-[240px] max-w-[340px] whitespace-normal px-3 py-2.5"><span className="font-medium">{r.name}</span>{accountHelp(r.code) && <span className="mt-0.5 block text-xs leading-snug text-slate-500">{accountHelp(r.code)!.w}</span>}</td>
                <td className="px-3 py-2.5 text-right">{r.open > 0 ? money(r.open) : ""}</td><td className="px-3 py-2.5 text-right">{r.open < 0 ? money(-r.open) : ""}</td>
                <td className="px-3 py-2.5 text-right">{n(r.debit)}</td><td className="px-3 py-2.5 text-right">{n(r.credit)}</td>
                <td className="px-3 py-2.5 text-right font-medium">{r.close > 0 ? money(r.close) : ""}</td><td className="px-3 py-2.5 text-right font-medium">{r.close < 0 ? money(-r.close) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 border-slate-200 font-semibold tabular-nums">
            <td className="px-3 py-3" colSpan={2}>Общо {td === tc && od === oc && cd === cc ? "· балансира ✓" : "· НЕ балансира"}</td>
            <td className="px-3 py-3 text-right">{money(od)}</td><td className="px-3 py-3 text-right">{money(oc)}</td>
            <td className="px-3 py-3 text-right">{money(td)}</td><td className="px-3 py-3 text-right">{money(tc)}</td>
            <td className="px-3 py-3 text-right">{money(cd)}</td><td className="px-3 py-3 text-right">{money(cc)}</td>
          </tr></tfoot>
        </table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">Период {dmy(from)} – {dmy(to)}. Натиснете номер на сметка за главната книга по нея и подробно обяснение кога се дебитира и кога се кредитира.</p>
      <Explain title="Как да чета ведомостта">
        <b>Начално салдо</b> е състоянието на сметката в началото на периода, <b>обороти</b> са движенията през периода, а <b>крайно салдо</b> е състоянието в края. <b>Дт</b> (дебит) е лявата страна, <b>Кт</b> (кредит) е дясната. Всеки запис има равни суми по дебит и кредит, затова общите суми отдолу трябва да са равни. Сметките за актив (каса, банка, клиенти) обикновено имат дебитно салдо. Задълженията (доставчици, заплати, данъци) и капиталът имат кредитно салдо.
      </Explain>
    </>
  );
}

async function Journal({ from, to, type }: { from: string; to: string; type?: string }) {
  const entries = await chronological(from, to, type || undefined);
  return (
    <>
      <PeriodFilter from={from} to={to} hidden={{ tab: "journal" }}>
        <label className="text-sm">Вид документ
          <select name="type" defaultValue={type ?? ""} className={input + " mt-1 h-11 w-48"}>
            <option value="">Всички</option>
            {Object.entries(DOC_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </PeriodFilter>
      {entries.length === 0 && <Card className="p-5 text-sm text-slate-500">Няма записи за периода.</Card>}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] whitespace-nowrap text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-3 py-3">№</th><th className="px-3 py-3">Дата</th><th className="px-3 py-3">Документ</th><th className="px-3 py-3">Основание</th><th className="px-3 py-3">Сметка</th><th className="px-3 py-3 text-right">Дебит</th><th className="px-3 py-3 text-right">Кредит</th><th className="px-2 py-3"><span className="sr-only">Действия</span></th>
          </tr></thead>
          <tbody className="tabular-nums">
            {entries.map((e) => e.lines.map((l, i) => (
              <tr key={`${e.id}-${i}`} className={cx("hover:bg-slate-50", i === 0 && "border-t border-slate-200")}>
                {i === 0 ? <>
                  <td className="px-3 py-2 align-top" rowSpan={e.lines.length}><Link href={`/ledger/entry/${e.id}`} className="font-medium text-emerald-700 hover:underline">{e.id}</Link></td>
                  <td className="px-3 py-2 align-top" rowSpan={e.lines.length}>{dmy(e.date)}</td>
                  <td className="px-3 py-2 align-top" rowSpan={e.lines.length}><Link href={sourceHref(e.doc_type, e.doc_id, e.id)} className="hover:underline">{docLabel(e.doc_type)}</Link>{e.doc_no ? ` № ${e.doc_no}` : ""}</td>
                  <td className="min-w-[200px] max-w-[360px] break-words px-3 py-2 align-top" rowSpan={e.lines.length} title={e.description}>{e.reversed_by ? <span className="mr-1 rounded bg-rose-50 px-1.5 text-xs font-medium text-rose-700">сторниран</span> : null}{e.description}{e.party ? ` · ${e.party}` : ""}</td>
                </> : null}
                <td className={cx("px-3 py-2 font-mono", l.credit && "pl-8")} title={l.name}>{l.debit ? "Дт" : "Кт"} {l.account}</td>
                <td className={cx("px-3 py-2 text-right", l.debit < 0 && "text-rose-600")}>{n(l.debit)}</td><td className={cx("px-3 py-2 text-right", l.credit < 0 && "text-rose-600")}>{n(l.credit)}</td>
                {i === 0 ? <td className="px-2 py-1.5 align-top" rowSpan={e.lines.length}><RowMenu label={`Действия за запис ${e.id}`} actions={entryActions(e)} /></td> : null}
              </tr>
            )))}
          </tbody>
        </table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">{entries.length} записа, подредени по дата.{entries.length >= 500 ? " Показани са първите 500. Стеснете периода." : ""}</p>
    </>
  );
}

async function Chart() {
  const rows = await accounts();
  const classes = ["Капитали", "Дълготрайни активи", "Материални запаси", "Разчети", "Финансови средства", "Разходи", "Приходи"];
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
      <Card className="divide-y divide-slate-100">
        {classes.map((cl, k) => (
          <div key={cl} className="p-4 md:px-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Клас {k + 1}: {cl}</p>
            <ul className="space-y-1 text-sm">
              {rows.filter((r) => r.code.startsWith(String(k + 1))).map((r) => (
                <li key={r.code}><Link href={`/ledger/account/${encodeURIComponent(r.code)}`} className="flex gap-3 rounded-lg px-2 py-1 hover:bg-slate-50"><span className="w-12 shrink-0 font-mono font-semibold">{r.code}</span><span className="min-w-0"><span className="block">{r.name}</span>{accountHelp(r.code) && <span className="block text-xs leading-snug text-slate-500">{accountHelp(r.code)!.w}</span>}</span></Link></li>
              ))}
            </ul>
          </div>
        ))}
      </Card>
      <div className="space-y-4">
      <Card className="p-5"><h2 className="font-semibold">Свои подсметки</h2><p className="mt-1 text-sm text-slate-600">Разделете сметка на по-подробни, напр. 6021 „Наем офис“ или 411/1 за отделен клиент.</p>
        <Link href="/ledger/accounts" className="mt-3 inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Подсметки</Link>
        <Link href="/ledger/recurring" className="ml-2 mt-3 inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Повтарящи се записи</Link></Card>
      <Explain title="Сметкопланът">
        <span className="flex gap-2"><BookOpen size={16} className="mt-0.5 shrink-0" />Сметките следват Националния сметкоплан. Документите (фактури, плащания, заплати) се осчетоводяват автоматично. Ръчно контиране е нужно само за неща без документ в програмата, например лихви, корекции или начисления.</span>
      </Explain>
      </div>
    </div>
  );
}

function entryActions(e: { id: number; doc_type: string; doc_id: number | null; reversed_by: number | null }): RowAction[] {
  const a: RowAction[] = [{ label: "Отвори записа", href: `/ledger/entry/${e.id}`, icon: "view" }];
  if (e.doc_type !== "storno" && e.doc_type !== "opening" && !e.reversed_by) a.push({ label: "Сторно", href: `/ledger/entry/${e.id}#storno`, icon: "undo" });
  if (e.doc_type !== "storno") a.push({ label: "Копирай като нов", href: `/ledger/new?copy=${e.id}`, icon: "copy" });
  if (e.doc_type === "manual" && !e.reversed_by) {
    a.push({ label: "Редактирай", href: `/ledger/entry/${e.id}?edit=1`, icon: "edit" });
    a.push({ label: "Изтрий", action: deleteManual, fields: { id: e.id }, danger: true, confirm: `Запис № ${e.id} ще се изтрие.` });
  } else a.push({ label: "Към документа", href: sourceHref(e.doc_type, e.doc_id, e.id), icon: "doc" });
  return a;
}
