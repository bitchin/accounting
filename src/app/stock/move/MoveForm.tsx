"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { saveMove } from "@/lib/stock-actions";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

type Item = { id: number; code: string; name: string; unit: string; type: string };
type Hand = { item_id: number; warehouse_id: number; qty: number; value: number };
type Inv = { id: number; number: string; party: string; date: string; net: number; description: string };
type Line = { item: string; qty: string; cost: string };

const eur = (c: number) => (c / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const n = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0;

export default function MoveForm({ type, items, warehouses, hand, invoices, saleInvoice, defaultInvoice, today }: {
  type: string; items: Item[]; warehouses: { id: number; name: string }[]; hand: Hand[]; invoices: Inv[]; saleInvoice?: { id: number; number: string; party: string; date: string } | null; defaultInvoice?: number; today: string;
}) {
  const [wh, setWh] = useState(String(warehouses[0]?.id ?? ""));
  const [source, setSource] = useState(invoices.length ? "invoice" : "401");
  const [lines, setLines] = useState<Line[]>([{ item: "", qty: "", cost: "" }]);
  const set = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const at = (id: string) => hand.find((h) => h.item_id === Number(id) && h.warehouse_id === Number(wh)) ?? { qty: 0, value: 0 };
  const issue = type !== "receipt";
  const pool = type === "production" ? items.filter((i) => i.type === "material") : items;
  const total = lines.reduce((s, l) => {
    if (!l.item) return s;
    if (!issue) return s + Math.round(n(l.qty) * n(l.cost) * 100);
    const h = at(l.item); return s + (h.qty > 0 ? Math.round((h.value / h.qty) * Math.min(n(l.qty), h.qty)) : 0);
  }, 0);

  return (
    <form action={saveMove} className="space-y-5">
      <input type="hidden" name="type" value={type} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        <label className="block text-sm">Дата<DateInput name="date" required defaultValue={saleInvoice?.date ?? today} className={input + " mt-1"} /></label>
        <label className="block text-sm">{type === "transfer" ? "От склад" : "Склад"}
          <select name="warehouse_id" value={wh} onChange={(e) => setWh(e.target.value)} className={input + " mt-1"}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </label>
        {type === "transfer" && <label className="block text-sm">Към склад
          <select name="to_warehouse_id" className={input + " mt-1"} defaultValue={warehouses.find((w) => String(w.id) !== wh)?.id}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </label>}
        {saleInvoice && <div className="text-sm sm:col-span-1"><span>Фактура</span><input type="hidden" name="invoice_id" value={saleInvoice.id} /><p className="mt-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">№ {saleInvoice.number} · {saleInvoice.party}</p></div>}
      </div>

      {type === "receipt" && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm">Откъде е доставката</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[["invoice", "По фактура за покупка", "фактурата вече е въведена"], ["401", "Фактурата идва по-късно", "записва се задължение към доставчика"], ["498", "Без документ / друго", "напр. внасяне от собственика; за уточнение"]].map(([v, l, d]) => (
              <label key={v} className="flex items-start gap-2 rounded-xl p-3 text-sm ring-1 ring-slate-200 has-[:checked]:bg-emerald-50 has-[:checked]:ring-emerald-500">
                <input type="radio" name="source" value={v} checked={source === v} onChange={() => setSource(v)} className="mt-1" disabled={v === "invoice" && !invoices.length} />
                <span><b>{l}</b><span className="block text-xs text-slate-500">{d}</span></span>
              </label>
            ))}
          </div>
          {source === "invoice" && <select name="invoice_id" className={input} required defaultValue={defaultInvoice}>{invoices.map((i) => <option key={i.id} value={i.id}>№ {i.number} · {i.party} · {i.description} · {eur(i.net)} без ДДС</option>)}</select>}
        </fieldset>
      )}

      {type === "production" && (
        <div className="grid grid-cols-1 gap-4 rounded-xl bg-emerald-50/60 p-4 ring-1 ring-emerald-100 sm:grid-cols-[1fr_160px] [&>*]:min-w-0">
          <label className="block text-sm">Произведена продукция<select name="out_item" required className={input + " mt-1"}>{items.filter((i) => i.type === "product").map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></label>
          <label className="block text-sm">Количество<input name="out_qty" inputMode="decimal" required className={input + " mt-1"} /></label>
          <p className="text-xs text-emerald-900 sm:col-span-2">Отдолу посочете вложените материали. Себестойността на продукцията е сумата от тях по средна цена: {eur(total)}.</p>
        </div>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">{type === "production" ? "Вложени материали" : "Артикули"}</p>
        <div className="space-y-2">
          {lines.map((l, i) => {
            const h = at(l.item), it = items.find((x) => String(x.id) === l.item);
            const over = issue && l.item && n(l.qty) > h.qty;
            return (
              <div key={i} className="grid grid-cols-1 gap-2 rounded-xl p-2 ring-1 ring-slate-200 sm:grid-cols-[1fr_120px_140px_40px] [&>*]:min-w-0">
                <select name="item" value={l.item} onChange={(e) => set(i, { item: e.target.value })} className={input}>
                  <option value="">Изберете артикул…</option>
                  {pool.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
                </select>
                <input name="qty" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} inputMode="decimal" placeholder={`к-во${it ? ` (${it.unit})` : ""}`} className={input + (over ? " ring-rose-400" : "")} />
                {issue ? <><input type="hidden" name="cost" value="" /><p className="self-center text-xs text-slate-500">{l.item ? <>налични {h.qty.toLocaleString("bg-BG")} · ср. {h.qty > 0 ? eur(Math.round(h.value / h.qty)) : "—"}</> : ""}</p></>
                  : <input name="cost" value={l.cost} onChange={(e) => set(i, { cost: e.target.value })} inputMode="decimal" placeholder="ед. цена €" className={input} />}
                <button type="button" onClick={() => setLines((ls) => ls.length > 1 ? ls.filter((_, k) => k !== i) : [{ item: "", qty: "", cost: "" }])} className="grid h-12 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Премахни"><X size={18} /></button>
                {over && <p className="text-xs text-rose-700 sm:col-span-4">Няма толкова в склада: налични {h.qty.toLocaleString("bg-BG")} {it?.unit}.</p>}
              </div>
            );
          })}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, { item: "", qty: "", cost: "" }])} className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"><Plus size={16} />Добави ред</button>
      </div>

      <label className="block text-sm">Бележка<input name="note" placeholder="по желание" className={input + " mt-1"} /></label>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-sm text-slate-600">{issue ? "Себестойност (по средна цена)" : "Стойност на доставката"}: <b className="tabular-nums text-slate-900">{eur(total)}</b></p>
        <button className="h-12 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запиши движението</button>
      </div>
    </form>
  );
}
