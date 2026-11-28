"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { addDaysIso, money, todayIso } from "@/lib/format";
import { saveAsset } from "@/lib/asset-actions";
import { ASSET_CATS } from "@/lib/assets";
import DateInput from "@/components/DateInput";

type Inv = { id: number; number: string; date: string; description: string; net: number; category: string; party: string };

export default function AssetForm({ invoices, err, preselect }: { invoices: Inv[]; err?: string; preselect?: string }) {
  const first = invoices.find((i) => String(i.id) === preselect) ?? invoices.find((i) => i.category === "asset");
  const [inv, setInv] = useState(first ? String(first.id) : "");
  const sel = invoices.find((i) => String(i.id) === inv);
  const [name, setName] = useState(sel?.description ?? "");
  const [cost, setCost] = useState(sel ? (sel.net / 100).toFixed(2) : "");
  const [date, setDate] = useState(sel?.date ?? todayIso());
  const [cat, setCat] = useState<string>(ASSET_CATS[0].key);
  const c = ASSET_CATS.find((x) => x.key === cat)!;
  const [years, setYears] = useState<string>(String(c.years));
  const pick = (id: string) => {
    setInv(id);
    const i = invoices.find((x) => String(x.id) === id);
    if (i) { setName(i.description); setCost((i.net / 100).toFixed(2)); setDate(i.date); }
  };
  const perMonth = Math.round((parseFloat(cost.replace(",", ".")) * 100) / (Number(years) * 12));
  return (
    <form action={saveAsset}>
      <Link href="/assets" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Дълготрайни активи</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">Нов дълготраен актив</h1>
      <Notice err={err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="space-y-5 p-5 md:p-6">
          <div>
            <label className="mb-1.5 block text-sm font-medium">От коя фактура?</label>
            <select name="invoice_id" className={input} value={inv} onChange={(e) => pick(e.target.value)}>
              {invoices.map((i) => <option key={i.id} value={i.id}>{i.party} · ф-ра {i.number} · {i.description} ({money(i.net)} без ДДС)</option>)}
              <option value="">Без фактура (наличен актив, за уточнение от счетоводител)</option>
            </select>
          </div>
          <div><label className="mb-1.5 block text-sm font-medium">Какво е?</label><input name="name" required className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="напр. Лаптоп Lenovo" /></div>
          <div>
            <label className="mb-1.5 block text-sm font-medium">Вид</label>
            <select name="category" className={input} value={cat} onChange={(e) => { setCat(e.target.value); setYears(String(ASSET_CATS.find((x) => x.key === e.target.value)!.years)); }}>
              {ASSET_CATS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">{c.tax === "—" ? c.hint : c.tax === "VI" ? `Данъчна категория VI по ЗКПО. ${c.hint}` : `Данъчна категория ${c.tax} по ЗКПО, до ${Math.round(c.taxRate * 100)}% годишно.`}{c.intangible ? " Нематериален актив." : ""}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1.5 block text-sm font-medium">Стойност без ДДС, EUR</label><input name="cost" required inputMode="decimal" className={input} value={cost} onChange={(e) => setCost(e.target.value)} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">В употреба от</label><DateInput name="date" required className={input} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Полезен живот, години</label><input name="years" type="number" min={1} max={100} required className={input} value={years} onChange={(e) => setYears(e.target.value)} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Инвентарен номер</label><input name="inventory_no" className={input} placeholder="по желание" /></div>
          </div>
          {perMonth > 0 && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Разход за амортизация: около <b>{money(perMonth)}</b> на месец, от месеца след {date ? "въвеждането в употреба" : "покупката"}.</p>}
          <button className="h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white transition hover:bg-emerald-700 sm:w-auto sm:px-8">Заведи актива</button>
        </Card>
        <Explain title="Какво ще стане">
          Активът влиза в баланса със стойността си без ДДС. Ако фактурата е записана като обикновен разход, програмата я прехвърля към активите. След това всеки месец част от стойността става разход. Кое е дълготраен актив зависи от прага в счетоводната ви политика. Попитайте счетоводителя, ако не сте сигурни.
        </Explain>
      </div>
    </form>
  );
}
