import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { accountCard, docLabel } from "@/lib/ledger";
import { period } from "@/lib/ledger-links";
import { NOW } from "@/lib/queries";
import { money } from "@/lib/format";
import { accountHelp, balanceHelp, classHelp } from "@/lib/account-help";
import PeriodFilter from "../../PeriodFilter";

export const dynamic = "force-dynamic";
const dmy = (d: string) => d.split("-").reverse().join(".");
const bal = (v: number) => (v === 0 ? "0,00 €" : `${money(Math.abs(v))} ${v > 0 ? "Дт" : "Кт"}`);

export default async function AccountPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ from?: string; to?: string; party?: string }> }) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const { from, to } = period(sp, NOW.date);
  const partyId = Number(sp.party) || undefined;
  const c = await accountCard(decodeURIComponent(code), from, to, partyId);
  if (!c) notFound();
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/ledger?tab=tb&from=${from}&to=${to}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Оборотна ведомост</Link>
        <PrintButton word={false} />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight"><span className="font-mono">{c.acc.code}</span> {c.acc.name}</h1>
      <p className="mb-5 text-slate-500">Главна книга (аналитичен регистър) · {dmy(from)} – {dmy(to)}</p>
      <AccountInfo code={c.acc.code} type={c.acc.type} />
      <div className="print:hidden"><PeriodFilter from={from} to={to} hidden={{ ...(partyId ? { party: String(partyId) } : {}) }} /></div>
      {partyId && <p className="mb-4 text-sm">Показани са само записите на един контрагент. <Link href={`/ledger/account/${code}?from=${from}&to=${to}`} className="font-medium text-emerald-700 underline">Покажи всички</Link></p>}
      {!partyId && c.byParty.length > 0 && (
        <Card className="mb-5 overflow-x-auto">
          <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">По контрагенти</p>
          <table className="w-full min-w-[560px] whitespace-nowrap text-sm tabular-nums">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-2">Контрагент</th><th className="px-3 py-2 text-right">Начално</th><th className="px-3 py-2 text-right">Дебит</th><th className="px-3 py-2 text-right">Кредит</th><th className="px-4 py-2 text-right">Крайно</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{c.byParty.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50"><td className="px-4 py-2"><Link href={`/ledger/account/${code}?from=${from}&to=${to}&party=${r.id}`} className="text-emerald-700 hover:underline">{r.name}</Link></td><td className="px-3 py-2 text-right">{bal(r.open)}</td><td className="px-3 py-2 text-right">{r.debit ? money(r.debit) : ""}</td><td className="px-3 py-2 text-right">{r.credit ? money(r.credit) : ""}</td><td className="px-4 py-2 text-right">{bal(r.open + r.debit - r.credit)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Начално салдо", bal(c.open)], ["Оборот Дт", money(c.debit)], ["Оборот Кт", money(c.credit)], ["Крайно салдо", bal(c.close)]].map(([l, v]) => (
          <Card key={l} className="p-4"><p className="text-xs uppercase tracking-wide text-slate-500">{l}</p><p className="mt-1 font-semibold tabular-nums">{v}</p></Card>
        ))}
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] whitespace-nowrap text-sm tabular-nums">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-3 py-3">Дата</th><th className="px-3 py-3">Запис</th><th className="px-3 py-3">Основание</th><th className="px-3 py-3">Контрагент</th><th className="px-3 py-3">Кор. сметка</th><th className="px-3 py-3 text-right">Дебит</th><th className="px-3 py-3 text-right">Кредит</th><th className="px-3 py-3 text-right">Салдо</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            <tr className="bg-slate-50 text-slate-600"><td className="px-3 py-2" colSpan={7}>Начално салдо към {dmy(from)}</td><td className="px-3 py-2 text-right">{bal(c.open)}</td></tr>
            {c.moves.map((m, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="px-3 py-2">{dmy(m.date)}</td>
                <td className="px-3 py-2"><Link href={`/ledger/entry/${m.entry_id}`} className="text-emerald-700 hover:underline">№ {m.entry_id}</Link> <span className="text-slate-500">{docLabel(m.doc_type)}{m.doc_no ? ` ${m.doc_no}` : ""}</span></td>
                <td className="min-w-[200px] max-w-[360px] break-words px-3 py-2" title={m.description}>{m.description}</td>
                <td className="max-w-[180px] truncate px-3 py-2" title={m.party ?? ""}>{m.party ?? ""}{m.qty ? <span className="text-slate-500"> · {Number(m.qty).toLocaleString("bg-BG", { maximumFractionDigits: 3 })} к-во</span> : null}{m.currency ? <span className="text-slate-500"> · {m.currency}</span> : null}</td>
                <td className="px-3 py-2 font-mono">{m.other ?? ""}</td>
                <td className="px-3 py-2 text-right">{m.debit ? money(m.debit) : ""}</td><td className="px-3 py-2 text-right">{m.credit ? money(m.credit) : ""}</td>
                <td className="px-3 py-2 text-right">{bal(m.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 border-slate-200 font-semibold"><td className="px-3 py-3" colSpan={5}>Обороти и крайно салдо</td><td className="px-3 py-3 text-right">{money(c.debit)}</td><td className="px-3 py-3 text-right">{money(c.credit)}</td><td className="px-3 py-3 text-right">{bal(c.close)}</td></tr></tfoot>
        </table>
      </Card>
    </>
  );
}

function AccountInfo({ code, type }: { code: string; type?: string }) {
  const h = accountHelp(code);
  if (!h) return null;
  return (
    <details className="mb-5 rounded-2xl bg-sky-50 p-4 text-sm ring-1 ring-sky-100 print:hidden" open>
      <summary className="cursor-pointer font-semibold text-sky-900">За какво служи тази сметка</summary>
      <p className="mt-2 text-slate-700">{h.w}{h.parent && <> (подсметка на <span className="font-mono">{h.parent}</span>)</>}</p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-white p-3 ring-1 ring-sky-100"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Дебит (Дт) при</p><p className="mt-1">{h.d}</p></div>
        <div className="rounded-xl bg-white p-3 ring-1 ring-sky-100"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Кредит (Кт) при</p><p className="mt-1">{h.k}</p></div>
      </div>
      {h.ex && <p className="mt-3 text-slate-700"><b>Пример:</b> {h.ex}</p>}
      <p className="mt-2 text-xs text-slate-500">{[type && balanceHelp(type), classHelp(code)].filter(Boolean).join(" ")}</p>
    </details>
  );
}
