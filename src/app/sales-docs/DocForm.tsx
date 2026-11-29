"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui";
import DateInput from "@/components/DateInput";
import { saveSalesDoc } from "@/lib/sales-docs-actions";
import { input } from "@/lib/styles";
import type { StockOpt } from "@/app/invoices/new/InvoiceForm";

type L = { k: number; d: string; unit: string; qty: string; price: string; rate: string; disc: string; item: string };
export type DocInit = { id?: number; kind: string; number: string; party_id: number | null; date: string; valid_until: string; status: string; note: string; lines: Omit<L, "k">[] };
let seq = 1;
const mk = (p: Partial<L> = {}): L => ({ k: seq++, d: "", unit: "бр.", qty: "1", price: "", rate: "20", disc: "", item: "", ...p });
const num = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0;
const eur = (c: number) => (c / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

export default function DocForm({ init, parties, items, prices, statuses, validLabel }: {
  init: DocInit; parties: { id: number; name: string; discount_pct?: number | null }[]; items: StockOpt[]; prices: boolean; statuses: string[]; validLabel: string | null;
}) {
  const [lines, setLines] = useState<L[]>(init.lines.length ? init.lines.map((l) => mk(l)) : [mk()]);
  const [party, setParty] = useState(String(init.party_id ?? parties[0]?.id ?? ""));
  const set = (k: number, p: Partial<L>) => setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...p } : l)));
  const pick = (k: number, id: string) => {
    const s = items.find((x) => String(x.id) === id);
    if (!s) return set(k, { item: "" });
    const disc = Number(parties.find((p) => String(p.id) === party)?.discount_pct) || 0;
    set(k, { item: id, d: s.name, unit: s.unit, price: (s.price / 100).toFixed(2).replace(".", ","), rate: String(s.vat_rate), disc: disc ? String(disc).replace(".", ",") : "" });
  };
  const calc = lines.map((l) => { const net = Math.round(num(l.qty) * num(l.price) * 100 * (1 - Math.min(100, Math.max(0, num(l.disc))) / 100)); return { net, vat: Math.round((net * Number(l.rate)) / 100) }; });
  const net = calc.reduce((s, c) => s + c.net, 0), vat = calc.reduce((s, c) => s + c.vat, 0);
  return (
    <form action={saveSalesDoc} className="space-y-5">
      {init.id && <input type="hidden" name="id" value={init.id} />}
      <input type="hidden" name="kind" value={init.kind} />
      <Card className="grid gap-4 p-5 sm:grid-cols-2 md:p-6">
        <label className="text-sm sm:col-span-2">Клиент
          <select name="party_id" value={party} onChange={(e) => setParty(e.target.value)} className={input + " mt-1"}>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label className="text-sm">Номер<input name="number" defaultValue={init.number} placeholder="автоматично" className={input + " mt-1"} disabled={!!init.id} /></label>
        <label className="text-sm">Дата<DateInput name="date" defaultValue={init.date} className={input + " mt-1"} /></label>
        {validLabel && <label className="text-sm">{validLabel}<DateInput name="valid_until" defaultValue={init.valid_until} className={input + " mt-1"} /></label>}
        <label className="text-sm">Състояние<select name="status" defaultValue={init.status || statuses[0]} className={input + " mt-1"}>{statuses.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="text-sm sm:col-span-2">Бележка (печата се в документа)<input name="note" defaultValue={init.note} className={input + " mt-1"} /></label>
      </Card>
      <Card className="p-5 md:p-6">
        <h2 className="mb-3 font-semibold">Редове</h2>
        <div className="space-y-4">
          {lines.map((l, i) => (
            <div key={l.k} className="rounded-xl p-3 ring-1 ring-slate-200 sm:p-4">
              <div className="flex items-start gap-2">
                <span className="mt-3 w-5 shrink-0 text-sm tabular-nums text-slate-400">{i + 1}</span>
                <input name="line_desc" aria-label="Описание" required className={input + " flex-1"} value={l.d} onChange={(e) => set(l.k, { d: e.target.value })} placeholder="Описание" />
                {lines.length > 1 && <button type="button" aria-label="Премахни реда" onClick={() => setLines((ls) => ls.filter((x) => x.k !== l.k))} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-400 ring-1 ring-slate-200 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={18} /></button>}
              </div>
              {items.length > 0 && <label className="mt-2 block text-xs text-slate-500 sm:pl-7">Артикул от склада
                <select className={input + " mt-1"} value={l.item} onChange={(e) => pick(l.k, e.target.value)}><option value="">Свободен ред</option>{items.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>}
              <input type="hidden" name="line_item" value={l.item} />
              <div className={"mt-3 grid grid-cols-2 gap-2 sm:pl-7 " + (prices ? "sm:grid-cols-[1fr_1fr_1.3fr_1fr_.8fr_1fr]" : "sm:grid-cols-2")}>
                <label className="text-xs text-slate-500">Количество<input name="line_qty" inputMode="decimal" className={input + " mt-1"} value={l.qty} onChange={(e) => set(l.k, { qty: e.target.value })} /></label>
                <label className="text-xs text-slate-500">Мярка<input name="line_unit" className={input + " mt-1"} value={l.unit} onChange={(e) => set(l.k, { unit: e.target.value })} /></label>
                {prices ? <>
                  <label className="text-xs text-slate-500">Ед. цена без ДДС<input name="line_price" inputMode="decimal" className={input + " mt-1"} value={l.price} onChange={(e) => set(l.k, { price: e.target.value })} /></label>
                  <label className="text-xs text-slate-500">ДДС<select name="line_rate" className={input + " mt-1"} value={l.rate} onChange={(e) => set(l.k, { rate: e.target.value })}><option value="20">20%</option><option value="9">9%</option><option value="0">0%</option></select></label>
                  <label className="text-xs text-slate-500">Отстъпка, %<input name="line_disc" inputMode="decimal" className={input + " mt-1"} value={l.disc} onChange={(e) => set(l.k, { disc: e.target.value })} /></label>
                  <div className="text-xs text-slate-500">Стойност<p className="mt-1 flex h-11 items-center justify-end font-medium tabular-nums text-slate-900">{eur(calc[i].net)}</p></div>
                </> : <><input type="hidden" name="line_price" value="0" /><input type="hidden" name="line_rate" value="20" /><input type="hidden" name="line_disc" value="" /></>}
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, mk()])} className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"><Plus size={18} />Добави ред</button>
        {prices && <div className="mt-4 text-right text-sm tabular-nums"><p>Основа: <b>{eur(net)}</b> · ДДС: <b>{eur(vat)}</b> · Общо: <b>{eur(net + vat)}</b></p></div>}
      </Card>
      <button className="h-12 rounded-xl bg-emerald-600 px-8 text-base font-semibold text-white hover:bg-emerald-700">Запиши</button>
    </form>
  );
}
