"use client";
import { useState } from "react";
import ViesCheck from "@/components/ViesCheck";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Info, Plus, Trash2 } from "lucide-react";
import { Card, Explain, cx } from "@/components/ui";
import { EXPENSE_CATS, INCOME_CATS } from "@/lib/accounts";
import { addDaysIso, amount, money, todayIso } from "@/lib/format";
import { saveInvoice } from "@/lib/actions";
import { updateInvoice } from "@/lib/edit-actions";
import { RC_EU, RC_LABEL, VAT_REASONS, type RcType } from "@/lib/invoice-lines";
import { input } from "@/lib/styles";
import { BGN_RATE, CURRENCIES } from "@/lib/fx";
import { fxRateHref } from "@/lib/places";
import DateInput from "@/components/DateInput";
import { grossUnitFromNet, netUnitFromGross } from "@/lib/vat-inclusive-price";
import { PAYMENT_METHODS } from "@/lib/invoice-payment";

export type PrefillLine = { description: string; unit: string; qty: string; price: string; rate: string; reason?: string | null; category: string; item_id?: string; discount?: string };
export type StockOpt = { id: number; code: string; name: string; unit: string; price: number; vat_rate: number; barcode: string | null };
export type Prefill = {
  partyId: string; partyName: string; eik: string; foreign: boolean; number: string; description: string;
  category: string; price: string; date: string; due: string; rate: string;
  /** Ако има редове, те заместват description/price/rate. */
  lines?: PrefillLine[];
  rcType?: RcType | null;
  currency?: string; fxRate?: string; partialCredit?: boolean; paymentMethod?: string; noReceipt?: boolean;
  /** Дата на данъчното събитие, ако е различна от датата на документа. */
  taxDate?: string;
  /** Фактурата се прави от оферта, поръчка или проформа с този номер. */
  fromDoc?: number;
};
/** Кредитно или дебитно известие към фактура. */
export type NoteFor = { type: "credit" | "debit"; refId: number; refNumber: string; refDate: string; partyName: string };

type L = { k: number; description: string; unit: string; qty: string; price: string; grossPrice?: string; rate: string; category: string; item: string; disc: string };
const UNITS = ["бр.", "кг", "л", "м", "м²", "час", "ден", "месец", "услуга", "к-т"];
const num = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0;
/** Ставката в една стойност: "20", "9", "0:vod", "0:export", "0:other0", "0:exempt". */
const RATE_OPTS: [string, string][] = [["20", "20%"], ["9", "9% (хотели)"], ...VAT_REASONS.filter((r) => r.key !== "nonreg").map((r) => [`0:${r.key}`, `0% · ${r.label}`] as [string, string])];
const toRateKey = (rate: string, reason?: string | null) => (rate === "0" ? `0:${reason || "other0"}` : rate === "9" ? "9" : "20");

let seq = 1;
const newLine = (p: Partial<L> = {}): L => ({ k: seq++, description: "", unit: "бр.", qty: "1", price: "", rate: "20", category: "", item: "", disc: "", ...p });

export default function InvoiceForm({ kind: initial, parties, prefill, banner, editId, vatRegistered = true, nextNumber, note, docLabel, extra, fxRates = {}, partialCreditOn = false, stockItems = [], warehouses = [], autoStockOn = true }: {
  kind: "out" | "in"; parties: { id: number; name: string; country: string; pay_days?: number | null; default_category?: string | null; discount_pct?: number | string | null }[]; prefill?: Prefill; banner?: React.ReactNode; editId?: number;
  vatRegistered?: boolean; nextNumber?: string; note?: NoteFor; docLabel?: string; extra?: React.ReactNode;
  /** Последни курсове за попълване (единици валута за 1 €). */
  fxRates?: Record<string, { rate: number; date: string }>;
  /** Фирмата има частичен данъчен кредит (чл. 73 ЗДДС). */
  partialCreditOn?: boolean;
  /** Артикули и складове за избор на ред и автоматично изписване. */
  stockItems?: StockOpt[]; warehouses?: { id: number; name: string }[]; autoStockOn?: boolean;
}) {
  const [kind, setKind] = useState(initial);
  const [partyId, setPartyId] = useState<string>(prefill ? prefill.partyId : String(parties[0]?.id ?? ""));
  const [foreign, setForeign] = useState(prefill?.foreign ?? false);
  const [rc, setRc] = useState<"" | RcType>(prefill?.rcType ?? "");
  const [ccy, setCcy] = useState(prefill?.currency ?? "EUR");
  const [fxRate, setFxRate] = useState(prefill?.fxRate ?? "");
  const [taxOn, setTaxOn] = useState(!!prefill?.taxDate);
  const fx = ccy === "EUR" ? 1 : num(fxRate) || fxRates[ccy]?.rate || (ccy === "BGN" ? BGN_RATE : 0);
  const cm = (c: number) => ccy === "EUR" ? money(c) : `${amount(c)} ${ccy}`;
  const party = parties.find((p) => String(p.id) === partyId);
  const eu = party ? party.country !== "BG" : partyId === "" && foreign;
  const cats = kind === "out" ? INCOME_CATS : EXPENSE_CATS;
  const defCat = prefill?.category || (party?.default_category && cats.some((c) => c.key === party.default_category) ? party.default_category : "") || cats[0].key;
  const [lines, setLines] = useState<L[]>(() => prefill?.lines?.length
    ? prefill.lines.map((l) => newLine({ description: l.description, unit: l.unit || "бр.", qty: l.qty || "1", price: l.price, rate: toRateKey(l.rate, l.reason), category: l.category, item: l.item_id ?? "", disc: l.discount ?? "" }))
    : [newLine({ description: prefill?.description ?? "", price: prefill?.price ?? "",
      rate: toRateKey(prefill?.rate ?? "20", prefill?.rate === "0" ? (prefill.foreign ? "vod" : "other0") : null) })]);

  const noVatOut = kind === "out" && !vatRegistered;      // чл. 113, ал. 9 ЗДДС
  const rcOn = kind === "in" && !!rc && (eu ? rc !== "163a" : rc === "163a"); // самоначисляване
  const euSale = kind === "out" && eu && vatRegistered;   // ВОД по подразбиране
  const effRate = (l: L) => {
    if (noVatOut) return { rate: 0, reason: "nonreg" };
    if (rcOn) return { rate: l.rate.startsWith("9") ? 9 : 20, reason: "" };
    const [r, reason] = l.rate.split(":");
    return { rate: Number(r), reason: reason ?? "" };
  };
  const calc = lines.map((l) => {
    const price = Math.round(num(l.price) * 100);
    const base = Math.round((num(l.qty) || 1) * price);
    const net = Math.round(((l.category || defCat) === "advance" ? base : Math.abs(base)) * (1 - Math.min(100, Math.max(0, num(l.disc))) / 100));
    const { rate } = effRate(l);
    return { net, vat: Math.round((net * rate) / 100), rate };
  });
  const sign = note?.type === "credit" ? -1 : 1;
  const net = calc.reduce((s, c) => s + c.net, 0), vat = calc.reduce((s, c) => s + c.vat, 0);
  const pay = rcOn ? net : net + vat;
  const pickItem = (k: number, id: string) => {
    const s = stockItems.find((x) => String(x.id) === id);
    if (!s) { set(k, { item: "" }); return; }
    const disc = Number(party?.discount_pct) || 0;
    set(k, { item: id, description: s.name, unit: s.unit, price: (s.price / 100).toFixed(2).replace(".", ","), grossPrice: undefined, rate: toRateKey(String(s.vat_rate)), disc: disc ? String(disc).replace(".", ",") : "" });
  };
  const hasItems = kind === "out" && !note && lines.some((l) => l.item);
  const set = (k: number, p: Partial<L>) => setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...p } : l)));
  const today = todayIso();
  const title = editId ? `Редакция: ${docLabel ?? "фактура"} ${prefill?.number ?? ""}`
    : note ? `${note.type === "credit" ? "Кредитно" : "Дебитно"} известие към фактура ${note.refNumber}`
    : kind === "out" ? "Нова фактура" : "Получена фактура";
  const back = editId ? `/invoices/${editId}` : note ? `/invoices/${note.refId}` : "/invoices";

  return (
    <form action={editId ? updateInvoice : saveInvoice}>
      {editId && <input type="hidden" name="id" value={editId} />}
      <input type="hidden" name="kind" value={kind} />
      {prefill?.fromDoc && <input type="hidden" name="from_doc" value={prefill.fromDoc} />}
      {note && <><input type="hidden" name="doc_type" value={note.type} /><input type="hidden" name="ref_invoice_id" value={note.refId} /></>}
      <Link href={back} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{editId || note ? "Назад" : "Фактури"}</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
      {banner}
      <div className={cx("mb-6 inline-flex rounded-xl bg-slate-200/60 p-1", (editId || note) && "hidden")}>
        {([["out", "Продавам"], ["in", "Купих"]] as const).map(([k, l]) => (
          <button type="button" key={k} onClick={() => { setKind(k); setLines((ls) => ls.map((l) => ({ ...l, category: "" }))); }} className={cx("rounded-lg px-4 py-2 text-sm font-medium transition", kind === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="space-y-5 p-5 md:p-6">
            {note ? (
              <>
                <input type="hidden" name="party_id" value={partyId} />
                <Field label={kind === "out" ? "Клиент" : "Доставчик"}><p className="font-medium">{note.partyName}</p></Field>
                <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-100">
                  {note.type === "credit"
                    ? "Кредитното известие намалява сумата по фактурата: при отстъпка, върната стока или грешка в повече. Оставете само редовете и количествата, с които намалявате."
                    : "Дебитното известие увеличава сумата по фактурата: при доначисляване или грешка в по-малко. Въведете само разликата."}
                </p>
              </>
            ) : (
              <>
                <Field label={kind === "out" ? "На кого продавате?" : "От кого купихте?"}>
                  <select name="party_id" className={input} value={partyId} onChange={(e) => {
                    const id = e.target.value;
                    setPartyId(id);
                  }}>
                    {parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.country !== "BG" ? " (ЕС)" : ""}</option>)}
                    <option value="">+ Нова фирма…</option>
                  </select>
                </Field>
                {party && eu && <ViesCheck key={party.id} partyId={party.id} />}
                {partyId === "" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Име на фирмата"><input name="party_name" required className={input} defaultValue={prefill?.partyName} /></Field>
                    <Field label="ЕИК"><input name="eik" className={input} inputMode="numeric" defaultValue={prefill?.eik} /></Field>
                    <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" name="eu" checked={foreign} onChange={(e) => setForeign(e.target.checked)} className="h-4 w-4 accent-emerald-600" />Фирмата е от друга държава в ЕС</label>
                  </div>
                )}
              </>
            )}
            {kind === "in" ? (
              <Field label="Номер на документа"><input name="number" required className={input} placeholder="както е на документа" defaultValue={prefill?.number} /></Field>
            ) : (
              <Field label="Номер" hint={editId ? undefined : "Оставете празно и програмата ще сложи следващия поред номер."}>
                <input name="number" className={input} inputMode="numeric" placeholder={nextNumber ? `следващ: ${nextNumber}` : "автоматично"} defaultValue={editId ? prefill?.number : ""} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Дата"><DateInput name="date" defaultValue={prefill?.date || today} className={input} /></Field>
              <Field label="Да се плати до"><DateInput key={partyId} name="due" defaultValue={prefill?.due || addDaysIso(today, party?.pay_days ?? 14)} className={input} /></Field>
            </div>
            <Field label="Начин на плащане" hint="Посочва договорения начин; самото плащане се записва отделно.">
              <select name="payment_method" className={input} defaultValue={prefill?.paymentMethod ?? "bank"}>
                {Object.entries(PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            {kind === "out" && (
              <label className="-mt-1 flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="no_receipt" defaultChecked={prefill?.noReceipt ?? false} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                <span>Без касов бон: плащането е по банка и продажбата не е минала през касовия апарат. На фактурата ще пише, че касов бон не е издаден.</span>
              </label>
            )}
            {taxOn ? (
              <Field label="Дата на данъчното събитие" hint={kind === "out" ? "Денят, в който е извършена доставката или услугата. Фактурата трябва да се издаде до 5 дни след него (чл. 113 ЗДДС). Ако е същият ден като датата на фактурата, оставете празно." : "Датата на доставката, ако е посочена отделно на фактурата."}>
                <DateInput name="tax_date" defaultValue={prefill?.taxDate || ""} className={input} />
              </Field>
            ) : (
              <button type="button" onClick={() => setTaxOn(true)} className="-mt-1 text-left text-sm font-medium text-emerald-700 hover:underline">Доставката е на друга дата? Добавете дата на данъчното събитие</button>
            )}
            {extra}
            {!note && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Валута">
                  <select name="currency" className={input} value={ccy} onChange={(e) => { const c = e.target.value; setCcy(c); setFxRate(c === "BGN" ? String(BGN_RATE).replace(".", ",") : c !== "EUR" && fxRates[c] ? String(fxRates[c].rate).replace(".", ",") : ""); }}>
                    {CURRENCIES.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
                    {!CURRENCIES.some(([c]) => c === ccy) && <option value={ccy}>{ccy}</option>}
                  </select>
                </Field>
                {ccy !== "EUR" && <Field label={`Курс: ${ccy} за 1 €`} hint={<>
                  {fxRates[ccy] ? `Последен курс от ${fxRates[ccy].date.split("-").reverse().join(".")}. Оставете празно за курса към датата на фактурата. ` : `Още няма изтеглени курсове за ${ccy}. Напишете курса тук или `}
                  <FxRateLink ccy={ccy}>{fxRates[ccy] ? "Виж курса към датата" : "изтеглете го от ЕЦБ"}</FxRateLink>{fxRates[ccy] ? "" : "."}
                </>}>
                  <input name="fx_rate" inputMode="decimal" className={input} value={fxRate} onChange={(e) => setFxRate(e.target.value)} placeholder={fxRates[ccy] ? String(fxRates[ccy].rate).replace(".", ",") : "напр. 1,08"} />
                </Field>}
              </div>
            )}
            {note && prefill?.currency && prefill.currency !== "EUR" && <><input type="hidden" name="currency" value={prefill.currency} /><input type="hidden" name="fx_rate" value={prefill.fxRate ?? ""} /></>}
            {kind === "in" && partialCreditOn && !rcOn && (
              <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" name="partial_credit" defaultChecked={prefill?.partialCredit} className="mt-0.5 h-4 w-4 accent-emerald-600" /><span>Частичен данъчен кредит (чл. 73 ЗДДС): покупката се ползва и за освободени доставки, ДДС се приспада по коефициента.</span></label>
            )}
            {kind === "in" && eu && vatRegistered && (
              <Field label="Покупка от фирма в ЕС" hint="При покупка от ЕС доставчикът не начислява ДДС. Вие го начислявате сами с протокол и в същия месец го приспадате, затова не плащате нищо допълнително.">
                <select name="rc_type" className={input} value={rc} onChange={(e) => setRc(e.target.value as "" | RcType)}>
                  <option value="">Без самоначисляване</option>
                  {RC_EU.map((k) => <option key={k} value={k}>Самоначисляване: {RC_LABEL[k]}</option>)}
                </select>
              </Field>
            )}
            {kind === "in" && !eu && vatRegistered && (
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="rc_type" value="163a" checked={rc === "163a"} onChange={(e) => setRc(e.target.checked ? "163a" : "")} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                <span>Вътрешно обратно начисляване (чл. 163а ЗДДС): купувате отпадъци, скрап, хартия за рециклиране или зърнени и технически култури и доставчикът не е начислил ДДС. Вие начислявате ДДС с протокол и в същия месец го приспадате.</span>
              </label>
            )}
            {noVatOut && <p className="flex gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-100"><Info size={16} className="mt-0.5 shrink-0" />Фирмата не е регистрирана по ДДС, затова фактурата е без ДДС. На нея ще пише „Основание: чл. 113, ал. 9 ЗДДС“.</p>}
          </Card>

          <Card className="p-5 md:p-6">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{kind === "out" ? "Какво продавате" : "Какво купихте"}</h2><span className="text-sm text-slate-500">{lines.length} {lines.length === 1 ? "ред" : "реда"}</span></div>
            <div className="space-y-4">
              {lines.map((l, i) => (
                <div key={l.k} className="rounded-2xl bg-slate-50/60 p-3 ring-1 ring-slate-200 sm:p-4">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="mt-3 w-5 shrink-0 text-sm tabular-nums text-slate-400">{i + 1}</span>
                    <input name="line_desc" required aria-label="Описание" className={input + " min-w-0 flex-1"} value={l.description} onChange={(e) => set(l.k, { description: e.target.value })} placeholder={kind === "out" ? "напр. Ябълков сок 1 л" : "напр. Гориво за бус"} />
                    {lines.length > 1 && <button type="button" aria-label="Премахни реда" onClick={() => setLines((ls) => ls.filter((x) => x.k !== l.k))} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-400 ring-1 ring-slate-200 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={18} /></button>}
                  </div>
                  {kind === "out" && !note && stockItems.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr] sm:pl-7">
                      <label className="text-xs text-slate-500">Артикул от склада
                        <select className={input + " mt-1"} value={l.item} onChange={(e) => pickItem(l.k, e.target.value)}>
                          <option value="">Без артикул (свободен ред)</option>
                          {stockItems.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-slate-500">Баркод
                        <input className={input + " mt-1"} inputMode="numeric" placeholder="сканирайте" onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} onChange={(e) => { const s = stockItems.find((x) => x.barcode && x.barcode === e.target.value.trim()); if (s) { pickItem(l.k, String(s.id)); e.target.value = ""; } }} />
                      </label>
                    </div>
                  )}
                  <input type="hidden" name="line_item" value={l.item} />
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:pl-7">
                    <label className="text-xs text-slate-500">Количество<input name="line_qty" inputMode="decimal" className={input + " mt-1"} value={l.qty} onChange={(e) => set(l.k, { qty: e.target.value })} /></label>
                    <label className="text-xs text-slate-500">Мярка
                      <select name="line_unit" className={input + " mt-1"} value={l.unit} onChange={(e) => set(l.k, { unit: e.target.value })}>{[...new Set([l.unit, ...UNITS])].map((u) => <option key={u}>{u}</option>)}</select>
                    </label>
                    <label className="text-xs text-slate-500">Отстъпка, %<input name="line_disc" inputMode="decimal" placeholder="0" className={input + " mt-1"} value={l.disc} onChange={(e) => set(l.k, { disc: e.target.value })} /></label>
                  </div>
                  <div className="mt-4 sm:pl-7">
                    <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200 sm:p-4">
                      <div className="mb-3 flex items-baseline justify-between gap-2"><p className="text-sm font-semibold text-slate-800">Единична цена</p><p className="text-xs text-slate-500">Попълнете едно от двете</p></div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block min-w-0 text-xs font-medium text-slate-600">Цена без ДДС · {ccy}<input name="line_price" required inputMode="decimal" placeholder="0.00" className={input + " mt-1"} value={l.price} onChange={(e) => set(l.k, { price: e.target.value, grossPrice: undefined })} /></label>
                        <label className="block min-w-0 text-xs font-semibold text-emerald-800">Цена с ДДС · {ccy}
                          <input aria-label="Ед. цена с ДДС" inputMode="decimal" className={input + " mt-1 ring-1 ring-emerald-200 focus:ring-emerald-500"} value={l.grossPrice ?? (l.price ? (grossUnitFromNet(Math.round(num(l.price) * 100), effRate(l).rate) / 100).toFixed(2) : "")}
                            onChange={(e) => { const grossPrice = e.target.value; const gross = Math.round(num(grossPrice) * 100); set(l.k, { grossPrice, price: grossPrice.trim() ? (netUnitFromGross(gross, effRate(l).rate) / 100).toFixed(2) : "" }); }} />
                        </label>
                      </div>
                    {l.grossPrice && grossUnitFromNet(Math.round(num(l.price) * 100), effRate(l).rate) !== Math.round(num(l.grossPrice) * 100) && <p className="mt-1 text-xs text-amber-700">Заради закръгляване въведената единична цена с ДДС не може да се получи точно. Проверете изчислената сума на реда.</p>}
                      <p className="mt-2 text-xs text-slate-500">Например 120.00 с ДДС при ставка 20% става 100.00 без ДДС. Отстъпката се прилага след това.</p>
                    </div>
                  </div>
                  <div className={cx("mt-4 grid grid-cols-1 gap-3 sm:pl-7", !noVatOut && "sm:grid-cols-2")}>
                    {rcOn ? (
                      <label className="text-xs text-slate-500">Ставка за самоначисляване
                        <select className={input + " mt-1"} value={l.rate.startsWith("9") ? "9" : "20"} onChange={(e) => set(l.k, { rate: e.target.value, grossPrice: undefined })}><option value="20">20%</option><option value="9">9% (настаняване в хотел и др.)</option></select>
                        <input type="hidden" name="line_rate" value={effRate(l).rate} /><input type="hidden" name="line_reason" value="" />
                      </label>
                    ) : noVatOut ? <><input type="hidden" name="line_rate" value={effRate(l).rate} /><input type="hidden" name="line_reason" value={effRate(l).reason} /></> : (
                      <label className="text-xs text-slate-500">ДДС
                        <select className={input + " mt-1"} value={l.rate} onChange={(e) => set(l.k, { rate: e.target.value, grossPrice: undefined })}>{RATE_OPTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                        <input type="hidden" name="line_rate" value={l.rate.split(":")[0]} /><input type="hidden" name="line_reason" value={l.rate.split(":")[1] ?? ""} />
                      </label>
                    )}
                    <label className="text-xs text-slate-500">Вид
                      <select name="line_cat" className={input + " mt-1"} value={l.category || defCat} onChange={(e) => set(l.k, { category: e.target.value })} key={kind + partyId}>{cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
                    </label>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 text-sm sm:ml-7"><span className="text-slate-500">Общо без ДДС</span><span className="font-semibold tabular-nums text-slate-900">{cm(sign * calc[i].net)}</span></div>
                  {(l.category || defCat) === "advance" && <p className="mt-2 text-xs text-slate-500 sm:pl-7">Аванс: при авансова фактура цената е положителна. В окончателната фактура добавете ред „Приспадане на аванс по фактура № …“ с вид „Аванс“ и цена с минус, например -500. ДДС върху аванса се приспада автоматично.</p>}
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setLines((ls) => [...ls, newLine({ rate: ls[ls.length - 1]?.rate ?? "20", category: ls[ls.length - 1]?.category ?? "", unit: ls[ls.length - 1]?.unit ?? "бр." })])}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50 sm:w-auto sm:px-4"><Plus size={18} />Добави ред</button>
            {hasItems && warehouses.length > 0 && (
              <div className="mt-4 space-y-2 rounded-xl bg-sky-50 p-4 ring-1 ring-sky-100">
                <label className="flex items-start gap-2 text-sm text-sky-950"><input type="checkbox" name="auto_stock" defaultChecked={autoStockOn} className="mt-0.5 h-4 w-4 accent-emerald-600" /><span>Изпиши артикулите от склада при записване на фактурата. Себестойността се взема по средна цена и отива в разходите автоматично.</span></label>
                <label className="block text-xs text-slate-600">От кой склад<select name="warehouse_id" className={input + " mt-1"}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
              </div>
            )}
            {euSale && lines.some((l) => !l.rate.startsWith("0")) && <p className="mt-3 text-xs text-amber-700">Клиентът е от ЕС. Ако е фирма с ДДС номер и стоката излиза от България, изберете „0% · Доставка в ЕС (ВОД)“.</p>}
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <Row label="Сума без ДДС" value={cm(sign * net)} />
            {!noVatOut && <Row label={rcOn ? "ДДС (самоначислен, не се плаща)" : "ДДС"} value={cm(sign * vat)} />}
            <div className="my-3 border-t border-dashed border-slate-200" />
            <Row label={note?.type === "credit" ? (kind === "out" ? "Намалява вземането с" : "Намалява дълга с") : kind === "out" ? "Клиентът ще плати" : "Ще платите"} value={cm(note?.type === "credit" ? pay : sign * pay)} big />
            {ccy !== "EUR" && <p className="text-right text-sm text-slate-500">{fx ? `≈ ${money(Math.round((note?.type === "credit" ? pay : sign * pay) / fx))} по курс ${String(fx).replace(".", ",")}` : "Курсът ще се вземе към датата на фактурата."}</p>}
            <button disabled={!net} className="mt-5 h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-40">
              {editId ? "Запази промените" : note ? "Издай известието" : kind === "out" ? "Издай фактурата" : "Запиши фактурата"}
            </button>
          </Card>
          <Explain title="Какво ще стане">
            <ul className="mt-1 list-disc space-y-1 pl-4">
              {note?.type === "credit" ? <>
                <li>Сумата по фактура {note.refNumber} намалява с {money(pay)}.</li>
                {!noVatOut && <li>В дневника по ДДС известието влиза с минус.</li>}
              </> : rcOn ? <>
                <li>Ще се създаде протокол за самоначисляване с ДДС {money(vat)}.</li>
                <li>Същият ДДС се приспада, затова за месеца не плащате повече.</li>
                <li>На доставчика дължите {money(net)}.</li>
              </> : kind === "out" ? <>
                <li>{noVatOut ? "Без ДДС, защото фирмата не е регистрирана." : lines.some((l) => l.rate === "0:vod") ? "Доставките в ЕС влизат в декларацията VIES." : `${money(vat)} ДДС се добавят към сумата, която внасяте до 14-о число.`}</li>
                <li>Приходът увеличава печалбата за месеца.</li>
                <li>Ще ви напомним, ако клиентът не плати до падежа.</li>
              </> : <>
                <li>Разходът намалява печалбата, а с нея и данъка.</li>
                <li>{vat ? `${money(vat)} ДДС ви се приспадат от ДДС, който дължите.` : "Без ДДС за приспадане."}</li>
                <li>Ще ви напомним за плащането преди падежа.</li>
              </>}
            </ul>
          </Explain>
        </div>
      </div>
    </form>
  );
}

/** Линк към курса на валутата към датата от формата; в нов раздел, за да не се губи попълненото. */
function FxRateLink({ ccy, children }: { ccy: string; children: React.ReactNode }) {
  return (
    <a href={fxRateHref(ccy)} target="_blank" rel="noopener" className="font-semibold text-emerald-700 underline decoration-current/40 underline-offset-2 hover:decoration-current"
      onClick={(e) => {
        const d = (e.currentTarget.closest("form")?.elements.namedItem("date") as HTMLInputElement | null)?.value ?? "";
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) e.currentTarget.href = fxRateHref(ccy, d);
      }}>{children}<ArrowUpRight size={12} className="ml-0.5 inline align-[-1px]" /></a>
  );
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-slate-800">{label}</label>
      {children}
      {hint && <p className="mt-1.5 flex gap-1.5 text-xs text-slate-500"><Info size={14} className="mt-px shrink-0" /><span>{hint}</span></p>}
    </div>
  );
}
function Row({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 py-1"><span className={cx("text-slate-600", big ? "font-medium text-slate-900" : "text-sm")}>{label}</span><span className={cx("tabular-nums", big ? "text-2xl font-semibold" : "font-medium")}>{value}</span></div>;
}
