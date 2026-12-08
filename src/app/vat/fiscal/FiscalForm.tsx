"use client";
import { useState } from "react";
import DateInput from "@/components/DateInput";
import { saveFiscalReport } from "@/lib/fiscal-actions";
import { FISCAL_GROUPS, REVENUE_ACCOUNTS, fiscalProblems, fiscalTotals, zeroGroups, type FiscalAmounts, type GroupKey } from "@/lib/fiscal";
import { input } from "@/lib/styles";
import { money } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/invoice-payment";

export type FiscalValues = { id?: number; device: string; fm: string; date_from: string; date_to: string; first_block: string; last_block: string; amounts: FiscalAmounts; account: string; note: string | null };

const show = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const parse = (s: string) => Math.round((parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0) * 100);
const eur = money;

/** Форма за отчет от касов апарат: групите от отчета, сторното и какво става с парите. Показва сметките на живо. */
export type InvoiceChoice = { id: number; number: string; date: string; party: string; net: number; vat: number; payment_method: string; no_receipt: boolean };

export default function FiscalForm({ v, account, invoices = [] }: { v?: FiscalValues; account?: string; invoices?: InvoiceChoice[] }) {
  const empty: FiscalAmounts = { turnover: zeroGroups(), vat: zeroGroups(), sTurnover: zeroGroups(), sVat: zeroGroups(), invoicedBase: 0, invoicedVat: 0, card: 0 };
  const [a, setA] = useState<FiscalAmounts>(v?.amounts ?? empty);
  const [from, setFrom] = useState(v?.date_from ?? ""), [to, setTo] = useState(v?.date_to ?? "");
  const setG = (f: "turnover" | "vat" | "sTurnover" | "sVat", k: GroupKey, s: string) => setA((x) => ({ ...x, [f]: { ...x[f], [k]: parse(s) } }));
  // издадените фактури в периода: отметнатите са платени с касов бон и се изваждат от оборота
  const inPeriod = invoices.filter((i) => from && to && i.date >= from && i.date <= to);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(v?.amounts.invoiceIds ?? invoices.filter((i) => !i.no_receipt).map((i) => i.id)));
  const sel = inPeriod.filter((i) => picked.has(i.id));
  const useList = inPeriod.length > 0;
  const eff: FiscalAmounts = useList ? { ...a, invoicedBase: sel.reduce((s, i) => s + i.net, 0), invoicedVat: sel.reduce((s, i) => s + i.vat, 0) } : a;
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const t = fiscalTotals(eff), problems = fiscalProblems(eff, { from, to });
  const cell = input + " text-right tabular-nums";
  const small = "h-10 w-full min-w-0 rounded-lg bg-white px-2 text-right text-sm tabular-nums ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:bg-slate-50";
  return (
    <form action={saveFiscalReport} className="space-y-4">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Касов апарат (ФУ №)<input name="device" defaultValue={v?.device} placeholder="напр. BN025136" className={input + " mt-1 font-mono"} /></label>
        <label className="text-sm">Фискална памет (ФП №)<input name="fm" defaultValue={v?.fm} placeholder="по желание" className={input + " mt-1 font-mono"} /></label>
        <label className="text-sm">От дата<DateInput name="date_from" required value={from} onChange={(e) => setFrom(e.target.value)} className={input + " mt-1"} /></label>
        <label className="text-sm">До дата<DateInput name="date_to" required value={to} onChange={(e) => setTo(e.target.value)} className={input + " mt-1"} /></label>
        <label className="text-sm">Първи дневен отчет (блок)<input name="first_block" defaultValue={v?.first_block} className={input + " mt-1 font-mono"} /></label>
        <label className="text-sm">Последен дневен отчет (блок)<input name="last_block" defaultValue={v?.last_block} className={input + " mt-1 font-mono"} /></label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[400px] table-fixed text-sm">
          <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="w-14 py-1 pr-2">Група</th><th className="px-1 py-1 text-right">Оборот</th><th className="px-1 py-1 text-right">ДДС</th><th className="px-1 py-1 text-right">Сторно оборот</th><th className="py-1 pl-1 text-right">Сторно ДДС</th></tr></thead>
          <tbody>
            {FISCAL_GROUPS.map((g) => (
              <tr key={g.key}>
                <td className="py-1 pr-2"><b>{g.label}</b> <span className="text-xs text-slate-500">{g.rate}%</span></td>
                {(["turnover", "vat", "sTurnover", "sVat"] as const).map((f) => {
                  const name = { turnover: "t", vat: "v", sTurnover: "st", sVat: "sv" }[f] + "_" + g.key;
                  return <td key={f} className="px-0.5 py-1"><input name={name} inputMode="decimal" defaultValue={show(a[f][g.key])} disabled={f.endsWith("at") && g.rate === 0 && f !== "sTurnover"} onChange={(e) => setG(f, g.key, e.target.value)} className={small} /></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-slate-500">Препишете сумите от „СУМА ОБОРОТ, ДДС“ и „СУМА СТОРНО ОБОРОТ, ДДС“ на периодичния отчет. Оборотът е с ДДС.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Платено с карта, €<input name="card" inputMode="decimal" defaultValue={show(a.card)} onChange={(e) => setA((x) => ({ ...x, card: parse(e.target.value) }))} className={cell + " mt-1"} /></label>
        <label className="text-sm">Платено през Bolt, Glovo, Wolt, €<input name="platform" inputMode="decimal" placeholder="сама от банката" defaultValue={a.platformManual ? show(a.platform ?? 0) : ""} onChange={(e) => setA((x) => ({ ...x, platform: parse(e.target.value), platformManual: e.target.value.trim() !== "" }))} className={cell + " mt-1"} /><span className="mt-0.5 block text-xs text-slate-500">Оставете празно: програмата събира сама преводите от платформите и удържаните им фактури за месеца{a.platform && !a.platformManual ? ` (сега ${eur(a.platform)})` : ""}. Пишете сума само ако искате да я зададете сами.</span></label>
        <label className="text-sm">Приходът е от
          <select name="account" defaultValue={v?.account ?? account ?? "704"} className={input + " mt-1"}>{REVENUE_ACCOUNTS.map(([k, l]) => <option key={k} value={k}>{l} ({k})</option>)}</select>
        </label>
        {useList ? (
          <div className="col-span-2 rounded-xl p-3 ring-1 ring-slate-200">
            <p className="text-sm font-medium">Фактури, за които има и касов бон</p>
            <p className="text-xs text-slate-500">Отметнатите са минали през касата. Платените в брой или с карта се отбелязват като платени (начинът на плащане се сменя от „Редактирай“ на фактурата), а платените по банка или онлайн се засичат с банковото извлечение. Сумите им се изваждат от оборота, за да не се брои ДДС два пъти. Оставете неотметнати фактурите без касов бон: на тях ще пише, че касов бон не е издаден.</p>
            <div className="mt-2 flex gap-2 text-xs"><button type="button" onClick={() => setPicked((s) => new Set([...s, ...inPeriod.map((i) => i.id)]))} className="rounded-md px-2 py-1 text-sky-700 ring-1 ring-sky-200">Отметни всички</button><button type="button" onClick={() => setPicked((s) => { const n = new Set(s); inPeriod.forEach((i) => n.delete(i.id)); return n; })} className="rounded-md px-2 py-1 text-slate-600 ring-1 ring-slate-200">Махни отметките</button></div>
            <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
              {inPeriod.map((i) => (
                <li key={i.id}><label className="flex cursor-pointer items-center gap-2 py-1.5">
                  <input type="checkbox" name="inv_ids" value={i.id} checked={picked.has(i.id)} onChange={() => toggle(i.id)} className="h-4 w-4" />
                  <span className="min-w-0 flex-1 break-words">№ {i.number} · {i.date.split("-").reverse().join(".")} · {i.party} · {paymentMethodLabel(i.payment_method).toLowerCase()}</span>
                  <span className="tabular-nums">{eur(i.net + i.vat)}</span>
                </label></li>
              ))}
            </ul>
            <p className="mt-1 text-sm tabular-nums">Изваждат се: основа {eur(eff.invoicedBase)}, ДДС {eur(eff.invoicedVat)}</p>
            <input type="hidden" name="inv_list" value="1" />
          </div>
        ) : (
          <>
            <label className="text-sm">От тях по фактури: основа, €<input name="inv_base" inputMode="decimal" defaultValue={show(a.invoicedBase)} onChange={(e) => setA((x) => ({ ...x, invoicedBase: parse(e.target.value) }))} className={cell + " mt-1"} /></label>
            <label className="text-sm">ДДС по тези фактури, €<input name="inv_vat" inputMode="decimal" defaultValue={show(a.invoicedVat)} onChange={(e) => setA((x) => ({ ...x, invoicedVat: parse(e.target.value) }))} className={cell + " mt-1"} /></label>
            <p className="col-span-2 -mt-1 text-xs text-slate-500">Ако за някои продажби сте издали и фактура, тя вече е в дневника за продажби. Въведете ги тук (при 20%), за да не се отчетат два пъти.</p>
          </>
        )}
        <label className="col-span-2 text-sm">Бележка (по желание)<input name="note" defaultValue={v?.note ?? ""} className={input + " mt-1"} /></label>
      </div>

      <div className="rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
        <p className="font-semibold">Какво ще се запише</p>
        <ul className="mt-1 space-y-0.5 tabular-nums">
          <li>Продажби без фактура: <b>{eur(t.total)}</b>, от тях основа {eur(t.base)} и ДДС {eur(t.vat)}</li>
          <li>Каса (501): {eur(t.cash)}{t.card ? ` · С карта, чака превод от терминала (4981): ${eur(t.card)}` : ""}{a.platformManual ? (t.platform ? ` · Платено през платформите, чака превод от тях (4982): ${eur(t.platform)}` : "") : " · Платеното през платформите (4982) се смята само от преводите им и се вади от касата"}</li>
          <li className="text-slate-600">Дневник за продажби, документ вид 81: кл. 11 {eur(t.base20)} / кл. 21 {eur(t.vat20)}{t.base9 ? ` · кл. 13 ${eur(t.base9)} / кл. 24 ${eur(t.vat9)}` : ""}{t.exempt ? ` · кл. 19 ${eur(t.exempt)}` : ""}</li>
        </ul>
        {problems.map((p) => <p key={p} className="mt-1 text-amber-800">{p}</p>)}
      </div>
      <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">{v?.id ? "Запиши промените" : "Запиши отчета"}</button>
    </form>
  );
}
