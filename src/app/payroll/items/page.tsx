import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu from "@/components/RowMenu";
import { db } from "@/lib/db";
import { empExtra, payItemTypes, type PayItemType } from "@/lib/payroll-ext";
import { addGroupItems, savePayItemType, togglePayItemType } from "@/lib/payroll-ext-actions";
import { ITEM_KINDS } from "@/lib/payroll";
import { listEmployees, NOW } from "@/lib/queries";
import { money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";
import MonthInput from "@/components/MonthInput";

export const dynamic = "force-dynamic";

const eur = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");

function TypeForm({ t, back }: { t?: PayItemType; back: string }) {
  const ck = (on: boolean | undefined, name: string, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={on} className="h-5 w-5 rounded" />{label}</label>
  );
  return (
    <form action={savePayItemType} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="back" value={back} />
      {t && <input type="hidden" name="id" value={t.id} />}
      <label className="text-sm sm:col-span-2">Име<input name="name" required defaultValue={t?.name} placeholder="напр. Ваучери за храна" className={input + " mt-1"} /></label>
      <label className="text-sm">Вид<select name="kind" defaultValue={t?.kind ?? "earning"} className={input + " mt-1"}><option value="earning">Начисление (добавя се към заплатата)</option><option value="deduction">Удръжка (намалява сумата за превод)</option></select></label>
      <label className="text-sm">Сума по подразбиране, €<input name="default_amount" inputMode="decimal" defaultValue={eur(t?.default_amount ?? 0)} className={input + " mt-1"} /></label>
      <div className="space-y-2 sm:col-span-2">
        {ck(t?.taxable ?? true, "taxable", "Облага се с данък")}
        {ck(t?.insurable ?? true, "insurable", "Дължат се осигуровки")}
        {ck(t?.in_kind ?? false, "in_kind", "Дава се в натура, не се превежда по сметка (ваучери, карти)")}
      </div>
      <label className="text-sm sm:col-span-2">Необлагаем лимит на месец, €<input name="exempt_limit" inputMode="decimal" defaultValue={eur(t?.exempt_limit ?? 0)} placeholder="0 = няма" className={input + " mt-1"} />
        <span className="mt-1 block text-xs text-slate-500">До тази сума на служител за месеца няма нито данък, нито осигуровки. Над нея важат отметките горе.</span></label>
      <button className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 sm:w-auto">{t ? "Запази" : "Добави вида"}</button>
    </form>
  );
}

export default async function PayItemsPage({ searchParams }: { searchParams: Promise<{ p?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const back = `/payroll/items?p=${p}`;
  const [types, emps, ex] = await Promise.all([db().then((pg) => payItemTypes(pg, true)), listEmployees(), db().then(empExtra)]);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), first = `${p}-01`;
  const active = emps.filter((e) => ex.get(e.id)?.contract_type !== "self" && e.start_date <= last && (!e.end_date || e.end_date >= first));
  return (
    <>
      <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title="Начисления и удръжки" subtitle="Ваши видове с данъчно и осигурително третиране и групово въвеждане за месеца" />
      <Notice err={sp.err} ok={sp.saved && "Запазено."} />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="scroll-mt-20 p-5" id="group">
            <h2 className="font-semibold">Групово въвеждане за {monthName(m - 1)} {y}</h2>
            <p className="mt-1 text-sm text-slate-600">Едно начисление или удръжка за всички отбелязани служители наведнъж, например ваучери за храна или коледна премия.</p>
            <form action={addGroupItems} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">Месец<MonthInput name="p" defaultValue={p} className={input + " mt-1"} /></label>
                <label className="text-sm sm:col-span-2">Вид<select name="kind" className={input + " mt-1"}>
                  {types.filter((t) => t.active).map((t) => <option key={t.id} value={`type:${t.id}`}>{t.name}{t.default_amount ? ` (${money(t.default_amount)})` : ""}</option>)}
                  <optgroup label="Стандартни">{Object.entries(ITEM_KINDS).map(([k, v]) => <option key={k} value={`kind:${k}`}>{v}</option>)}</optgroup>
                </select></label>
                <label className="text-sm">Сума на човек, €<input name="amount" required inputMode="decimal" className={input + " mt-1"} /></label>
                <label className="text-sm sm:col-span-2">Основание<input name="note" placeholder="по желание" className={input + " mt-1"} /></label>
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Служители</legend>
                {active.length === 0 ? <p className="text-sm text-slate-500">Няма служители на договор през месеца.</p> : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {active.map((e) => <label key={e.id} className="flex min-h-11 items-center gap-3 rounded-xl px-3 ring-1 ring-slate-200"><input type="checkbox" name="emp" value={e.id} defaultChecked className="h-5 w-5 rounded" /><span className="truncate">{e.name}</span></label>)}
                  </div>
                )}
              </fieldset>
              <button className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 sm:w-auto sm:px-8">Добави на отбелязаните</button>
            </form>
          </Card>

          <h2 className="font-semibold">Вашите видове</h2>
          <Card className="divide-y divide-slate-100">
            {types.map((t) => (
              <div key={t.id} className="relative">
              <div className="absolute right-3 top-3 z-10">
                <RowMenu label={`Действия за ${t.name}`} actions={[
                  ...(t.active ? [{ label: "Начисли на няколко служители", href: `/payroll/items?p=${y}-${String(m).padStart(2, "0")}#group`, icon: "debit" as const }] : []),
                  { label: t.active ? "Скрий от списъците" : "Покажи отново", action: togglePayItemType, fields: { id: t.id, back }, icon: t.active ? "lock" : "undo" },
                ]} />
              </div>
              <details className="group">
                <summary className={cx("flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4 pr-16", !t.active && "opacity-60")}>
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-slate-500">{t.kind === "earning" ? "начисление" : "удръжка"}{t.kind === "earning" && <>{" · "}{t.taxable ? "облагаемо" : "необлагаемо"} · {t.insurable ? "с осигуровки" : "без осигуровки"}{t.in_kind ? " · в натура" : ""}{t.exempt_limit ? ` · до ${money(t.exempt_limit)} без данък` : ""}</>}{!t.active && " · скрит"}</span>
                </summary>
                <div className="space-y-3 px-4 pb-4">
                  <TypeForm t={t} back={back} />
                  <form action={togglePayItemType}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={back} /><button className="text-sm font-medium text-slate-600 hover:underline">{t.active ? "Скрий от списъците" : "Покажи отново"}</button></form>
                </div>
              </details>
              </div>
            ))}
          </Card>
        </div>
        <div className="space-y-6">
          <Card className="p-5"><h2 className="mb-3 font-semibold">Нов вид</h2><TypeForm back={back} /></Card>
          <Explain title="Как се третират">
            Начисленията с отметка „облага се“ влизат в облагаемия доход, а с „осигуровки“ в осигурителния доход до максимума. Ваучерите за храна до лимита (примерно 102,26 € на месец) не се облагат и не се осигуряват. Лимитът се проверява всяка година в Закона за бюджета на ДОО. Дадените в натура не се превеждат по сметка: записват се срещу доставчика.
          </Explain>
        </div>
      </div>
    </>
  );
}
