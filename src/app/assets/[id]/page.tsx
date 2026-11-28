import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, HandCoins, Pencil, Wrench } from "lucide-react";
import { Badge, Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import Entries from "@/components/Entries";
import Attachments from "@/components/Attachments";
import { docEntries, getAsset, listParties, NOW, purchaseInvoicesForAssets } from "@/lib/queries";
import { db } from "@/lib/db";
import { deleteAsset, deleteImprovement, disposeAssetAction, saveImprovement, sellAsset, undisposeAsset, updateAsset } from "@/lib/asset-actions";
import { ASSET_CATS, assetCat, bookCost, dateMi, monthly, schedule, taxRateLabel } from "@/lib/assets";
import { input } from "@/lib/styles";
import { longDate, money, shortDate } from "@/lib/format";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Asset({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string; new?: string; disposed?: string; sold?: string }> }) {
  const id = Number((await params).id);
  const a = await getAsset(id);
  if (!a) notFound();
  const sp = await searchParams;
  const c = assetCat(a.category);
  const plan = schedule(a);
  const started = a.depr > 0 || a.tax_depr > 0;
  const [inEntries, outEntries, impEntries, parties, invoices] = await Promise.all([docEntries("asset", id), docEntries("asset_out", id),
    Promise.all(a.improvements.map((i) => docEntries("asset_imp", i.id!))).then((x) => x.flat()), listParties(), purchaseInvoicesForAssets()]);
  const pg = await db();
  const impRows = (await pg.query<{ id: number; date: string; amount: number; description: string; invoice_id: number | null }>("select id, date::text, amount, description, invoice_id from asset_improvements where asset_id=$1 order by date, id", [id])).rows;
  const lastRun = (await pg.query<{ k: number | null }>("select max(year*12+month-1) k from depr_runs")).rows[0].k;
  const impLocked = (d: string) => lastRun != null && lastRun >= dateMi(d) + 1;
  const total = bookCost(a);
  const reg = (await pg.query<{ vat_registered: boolean }>("select vat_registered from settings where id=1")).rows[0]?.vat_registered ?? true;
  return (
    <>
      <Link href="/assets" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Дълготрайни активи</Link>
      <Notice err={sp.err} ok={(sp.new && "Активът е заведен. Амортизацията започва от следващия месец.") || (sp.saved && "Промените са запазени.") || (sp.disposed && "Активът е отписан.") || (sp.sold && "Активът е продаден: издадена е фактура и е отписан от баланса.")} />
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{a.name} {a.disposed_on && <Badge tone="slate">Отписан</Badge>}</h1>
        <p className="text-slate-500">{c.label}{a.inventory_no ? ` · инв. № ${a.inventory_no}` : ""}{a.invoice_number ? ` · ф-ра ${a.invoice_number} от ${a.party}` : ""}</p>
        {(a.location || a.responsible) && <p className="text-sm text-slate-500">{[a.location && `Местоположение: ${a.location}`, a.responsible && `МОЛ: ${a.responsible}`].filter(Boolean).join(" · ")}</p>}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            <Info label="Стойност" value={money(total)} />
            <Info label="Амортизирано" value={money(a.depr)} />
            <Info label="Остатък" value={money(a.disposed_on ? 0 : total - a.depr)} />
            <Info label="На месец" value={money(monthly(a))} />
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold">План по години</h2>
            <p className="mb-3 text-sm text-slate-500">Счетоводна: {a.years} г. линейно. {c.tax === "—" ? "Не се амортизира за данъчни цели." : `Данъчна: категория ${c.tax}, ${taxRateLabel(a)} годишно.`}{a.improvements.length ? " Планът включва подобренията." : ""}</p>
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm tabular-nums [&_td]:px-2 [&_th]:px-2 [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-1.5 font-medium">Година</th><th className="py-1.5 text-right font-medium">Счетоводна</th><th className="py-1.5 text-right font-medium">Остатък</th><th className="py-1.5 text-right font-medium">Данъчна</th><th className="py-1.5 text-right font-medium">Данъчен остатък</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.map((r) => (
                    <tr key={r.year} className={r.year === NOW.year ? "bg-emerald-50/50" : ""}>
                      <td className="py-2">{r.year}</td><td className="py-2 text-right">{money(r.acc)}</td><td className="py-2 text-right text-slate-500">{money(r.book)}</td>
                      <td className="py-2 text-right">{money(r.tax)}</td><td className="py-2 text-right text-slate-500">{money(r.taxBook)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Wrench size={18} />Подобрения</h2>
            <p className="mt-1 text-sm text-slate-500">Разходи, които увеличават стойността или живота на актива (ремонт с подобрение, надграждане, нов двигател). Увеличават стойността от следващия месец. Остатъкът се разпределя за оставащия полезен живот.</p>
            {impRows.length > 0 && <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {impRows.map((i) => (
                <li key={i.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0"><span className="block truncate font-medium">{i.description}</span><span className="text-xs text-slate-500">{shortDate(i.date)} {i.date.slice(0, 4)}</span></span>
                    <span className="flex items-center gap-1 tabular-nums">{money(i.amount)}{!impLocked(i.date) && <ConfirmDelete small action={deleteImprovement} fields={{ id: i.id, asset_id: a.id }} label="Изтрий" warning="Изтриване?" />}</span>
                  </div>
                  {!impLocked(i.date) && !a.disposed_on && (
                    <details className="mt-1"><summary className="cursor-pointer text-xs font-medium text-slate-600">Редактирай</summary>
                      <form action={saveImprovement} className="mt-2 grid grid-cols-2 gap-2">
                        <input type="hidden" name="asset_id" value={a.id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="invoice_id" value={i.invoice_id ?? ""} />
                        <input name="description" defaultValue={i.description} className={input + " col-span-2"} />
                        <DateInput name="date" defaultValue={i.date} className={input} />
                        <input name="amount" inputMode="decimal" defaultValue={(i.amount / 100).toFixed(2)} className={input} />
                        <button className="col-span-2 h-10 rounded-xl bg-slate-900 text-sm font-semibold text-white">Запази</button>
                      </form>
                    </details>
                  )}
                </li>
              ))}
            </ul>}
            {!a.disposed_on && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-emerald-700">Добави подобрение</summary>
                <form action={saveImprovement} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input type="hidden" name="asset_id" value={a.id} />
                  <label className="text-sm sm:col-span-2">Какво е направено<input name="description" required placeholder="напр. Добавена памет и SSD" className={input + " mt-1"} /></label>
                  <label className="text-sm sm:col-span-2">От фактура<select name="invoice_id" className={input + " mt-1"}><option value="">Без фактура (за уточнение)</option>{invoices.map((v) => <option key={v.id} value={v.id}>{v.party} · {v.number} · {v.description} ({money(v.net)})</option>)}</select></label>
                  <label className="text-sm">Дата<DateInput name="date" required defaultValue={NOW.date} min={a.acquired_on} className={input + " mt-1"} /></label>
                  <label className="text-sm">Сума без ДДС, EUR<input name="amount" inputMode="decimal" required className={input + " mt-1"} /></label>
                  <button className="h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 sm:col-span-2">Добави</button>
                </form>
              </details>
            )}
          </Card>
          <Attachments entity="asset" id={id} back={`/assets/${id}`} />
          <Entries entries={[...inEntries, ...impEntries, ...outEntries]} />
        </div>

        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <details>
              <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold"><Pencil size={16} />Редактирай</summary>
              <form action={updateAsset} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={a.id} />
                <label className="block text-sm">Име<input name="name" defaultValue={a.name} className={input + " mt-1"} /></label>
                <label className="block text-sm">Инвентарен номер<input name="inventory_no" defaultValue={a.inventory_no} className={input + " mt-1"} /></label>
                <label className="block text-sm">Местоположение<input name="location" defaultValue={a.location} placeholder="напр. Офис, ет. 2" className={input + " mt-1"} /></label>
                <label className="block text-sm">Материално отговорно лице<input name="responsible" defaultValue={a.responsible} className={input + " mt-1"} /></label>
                <label className="block text-sm">Полезен живот, години<input name="years" type="number" min={1} max={100} defaultValue={a.years} className={input + " mt-1"} /></label>
                {!started ? <>
                  <label className="block text-sm">Вид<select name="category" defaultValue={a.category} className={input + " mt-1"}>{ASSET_CATS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
                  <label className="block text-sm">Стойност, EUR<input name="cost" inputMode="decimal" defaultValue={(a.cost / 100).toFixed(2)} className={input + " mt-1"} /></label>
                  <label className="block text-sm">В употреба от<DateInput name="date" defaultValue={a.acquired_on} className={input + " mt-1"} /></label>
                </> : <p className="text-xs text-slate-500">Вид, стойност и дата не се променят, защото вече има начислена амортизация. Промяната на полезния живот важи за следващите месеци.</p>}
                <button className="h-11 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Запази</button>
              </form>
            </details>
          </Card>
          <Card className="p-5">
            {a.disposed_on ? (
              <div className="space-y-3 text-sm">
                <p>Отписан на <b>{longDate(a.disposed_on)}</b>{a.dispose_reason ? ` (${a.dispose_reason})` : ""}. Остатъкът от {money(total - a.depr)} е отчетен като разход.</p>
                {a.sale_invoice_id && <p><Link href={`/invoices/${a.sale_invoice_id}`} className="font-semibold text-emerald-700 underline">Фактура за продажбата</Link>. Ако отмените отписването, анулирайте фактурата с кредитно известие.</p>}
                <ConfirmDelete action={undisposeAsset} fields={{ id: a.id }} label="Отмени отписването" warning="Активът отново ще е в употреба." />
              </div>
            ) : (
              <div className="space-y-4">
              <details>
                <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold"><HandCoins size={16} />Продай с фактура</summary>
                <form action={sellAsset} className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={a.id} />
                  <label className="block text-sm">Купувач<select name="party_id" className={input + " mt-1"}><option value="">Нов купувач…</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <div className="grid grid-cols-2 gap-2"><input name="party_name" placeholder="Име на нов купувач" className={input} /><input name="party_eik" placeholder="ЕИК" className={input} /></div>
                  <label className="block text-sm">Дата<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-sm">Цена без ДДС, EUR<input name="price" inputMode="decimal" required className={input + " mt-1"} /></label>
                    {reg ? <label className="block text-sm">ДДС<select name="vat_rate" defaultValue="20" className={input + " mt-1"}><option value="20">20%</option><option value="9">9%</option><option value="0">0% (освободена)</option></select></label> : <input type="hidden" name="vat_rate" value="0" />}
                  </div>
                  <p className="text-xs text-slate-500">Издава се фактура с приход „Други приходи“ (709), а остатъчната стойност {money(total - a.depr)} става разход (609). Печалбата или загубата от продажбата е разликата.</p>
                  <button className="h-10 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Продай и издай фактура</button>
                </form>
              </details>
              <details>
                <summary className="cursor-pointer text-sm font-medium text-rose-700">Отпиши без продажба (бракуван, откраднат, дарен)…</summary>
                <form action={disposeAssetAction} className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={a.id} />
                  <label className="block text-sm">Дата<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
                  <label className="block text-sm">Причина<select name="reason" className={input + " mt-1"}><option value="бракуване">Бракуване</option><option value="липса">Липса или кражба</option><option value="дарение">Дарение</option><option value="апорт">Апорт</option></select></label>
                  <p className="text-xs text-slate-500">Остатъчната стойност ({money(total - a.depr)}) става разход.</p>
                  <button className="h-10 w-full rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700">Отпиши</button>
                </form>
              </details>
              </div>
            )}
            {!started && <div className="mt-4"><ConfirmDelete action={deleteAsset} fields={{ id: a.id }} label="Изтрий актива" warning="Записите му ще се премахнат." /></div>}
          </Card>
          <Explain title="Две амортизации?">
            Счетоводната показва реалното износване и влиза в отчета за приходите и разходите. Данъчната е по нормите на закона. В годишната декларация по ЗКПО счетоводната се добавя обратно, а данъчната се изважда.
          </Explain>
        </div>
      </div>
    </>
  );
}
function Info({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 font-semibold tabular-nums">{value}</p></div>;
}
