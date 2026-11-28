import { Gavel } from "lucide-react";
import { Badge, Card, Explain, PageHeader, StatTile } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import DateInput from "@/components/DateInput";
import MonthInput from "@/components/MonthInput";
import { db } from "@/lib/db";
import { listGarnish } from "@/lib/payroll-more";
import { computeGarnish, deleteGarnish, saveGarnish, toggleGarnish } from "@/lib/payroll-more-actions";
import { ensurePayrollExt } from "@/lib/payroll-ext";
import { listEmployees, NOW } from "@/lib/queries";
import { input } from "@/lib/styles";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Garnishments({ searchParams }: { searchParams: Promise<{ p?: string; err?: string; saved?: string; computed?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  await ensurePayrollExt(pg);
  const p = /^\d{4}-\d{2}$/.test(sp.p ?? "") ? sp.p! : NOW.date.slice(0, 7);
  const [y, m] = p.split("-").map(Number);
  const [list, emps] = await Promise.all([listGarnish(pg), listEmployees()]);
  const name = new Map(emps.map((e) => [e.id, e.name]));
  const month = (await pg.query<{ employee_id: number; amount: number; note: string; garnish_id: number }>(
    "select employee_id, amount, note, garnish_id from pay_items where year=$1 and month=$2 and garnish_id is not null order by employee_id", [y, m])).rows;
  const active = list.filter((g) => g.active);
  return (
    <>
      <PageHeader title="Запори върху заплати" subtitle="Запорни съобщения от съдебни изпълнители и НАП, удръжки по чл. 446 ГПК" />
      <Notice err={sp.err} ok={(sp.saved && "Записано.") || (sp.computed !== undefined && `Изчислени удръжки: ${sp.computed}. Те са в заплатите за месеца.`)} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile tone="rose" label="Активни запори" value={active.length} hint={`${new Set(active.map((g) => g.employee_id)).size} служители`} />
        <StatTile tone="amber" label="Остатък за удържане" value={money(active.filter((g) => g.kind === "general").reduce((s, g) => s + Math.max(0, g.total - g.withheld), 0))} hint="по общите запори" />
        <StatTile tone="violet" label={`Удържано за ${String(m).padStart(2, "0")}.${y}`} value={money(month.reduce((s, r) => s + r.amount, 0))} hint="за превод на взискателите" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="divide-y divide-slate-100">
            {list.length === 0 && <p className="p-5 text-sm text-slate-500">Няма въведени запори.</p>}
            {list.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center gap-3 p-4 md:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{name.get(g.employee_id) ?? "?"} <Badge tone={g.kind === "alimony" ? "violet" : "red"}>{g.kind === "alimony" ? "Издръжка" : "Запор"}</Badge> {!g.active && <Badge>Спрян</Badge>}</p>
                  <p className="text-sm text-slate-500">{g.creditor}{g.enforcer ? ` · ${g.enforcer}` : ""}{g.case_no ? ` · дело ${g.case_no}` : ""} · получен {shortDate(g.received)} {g.received.slice(0, 4)}{g.iban ? ` · IBAN ${g.iban}` : ""}</p>
                  <p className="text-sm">{g.kind === "alimony" ? `${money(g.monthly)} месечно · удържано ${money(g.withheld)}` : `${money(g.total)} общо · удържано ${money(g.withheld)} · остават ${money(Math.max(0, g.total - g.withheld))}`}{g.children ? " · има деца" : ""}</p>
                </div>
                <form action={toggleGarnish}><input type="hidden" name="id" value={g.id} /><button className="h-9 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50">{g.active ? "Спри" : "Пусни отново"}</button></form>
                {g.withheld === 0 && <ConfirmDelete small action={deleteGarnish} fields={{ id: g.id }} label="Изтрий" warning="Запорът ще се премахне." />}
              </div>
            ))}
          </Card>
          <Card className="p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="font-semibold">Удръжки за месеца</h2><p className="text-sm text-slate-500">Сметнати от нетната заплата след данъци и осигуровки.</p></div>
              <form className="flex items-end gap-2"><MonthInput name="p" defaultValue={p} className={input + " h-10"} aria-label="Месец" /><button className="h-10 rounded-xl px-3 text-sm font-semibold ring-1 ring-slate-200">Покажи</button></form>
            </div>
            {month.length === 0 ? <p className="mt-3 text-sm text-slate-500">Няма изчислени удръжки за месеца.</p> : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">{month.map((r, i) => <li key={i} className="flex justify-between gap-3 py-2"><span>{name.get(r.employee_id)} · {r.note.replace("Запор: ", "")}</span><b className="tabular-nums">{money(r.amount)}</b></li>)}</ul>
            )}
            <form action={computeGarnish} className="mt-4">
              <input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} />
              <button className="h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800">Изчисли удръжките за {String(m).padStart(2, "0")}.{y}</button>
            </form>
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Gavel size={18} />Нов запор</h2>
            <form action={saveGarnish} className="mt-3 space-y-3">
              <label className="block text-sm">Служител<select name="employee_id" required className={input + " mt-1"}>{emps.filter((e) => !e.end_date || e.end_date >= NOW.date).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
              <label className="block text-sm">Вид<select name="kind" className={input + " mt-1"}><option value="general">Запор за дълг (с ограниченията по чл. 446 ГПК)</option><option value="alimony">Издръжка (месечна сума по решение)</option></select></label>
              <label className="block text-sm">Взискател<input name="creditor" required placeholder="напр. Банка ДСК ЕАД" className={input + " mt-1"} /></label>
              <label className="block text-sm">Съдебен изпълнител или НАП<input name="enforcer" placeholder="ЧСИ Иван Петров, рег. № 123" className={input + " mt-1"} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">Изп. дело №<input name="case_no" className={input + " mt-1"} /></label>
                <label className="block text-sm">Получен на<DateInput name="received" required defaultValue={NOW.date} className={input + " mt-1"} /></label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">Обща сума, €<input name="total" inputMode="decimal" className={input + " mt-1"} /></label>
                <label className="block text-sm">Месечно, €<input name="monthly" inputMode="decimal" placeholder="за издръжка" className={input + " mt-1"} /></label>
              </div>
              <label className="block text-sm">IBAN за превод<input name="iban" className={input + " mt-1"} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="children" className="h-5 w-5" />Служителят издържа деца (по-малка удръжка)</label>
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Запиши</button>
            </form>
          </Card>
          <Explain title="Колко се удържа">
            От нетната заплата: до минималната заплата – 1/10 (1/20 при деца); до 2 минимални – 1/3 (1/4); до 4 минимални – 1/2 (1/3); над 4 минимални – всичко над тях плюс 1/2 (1/3) от 4 минимални. Издръжката се удържа в пълния размер по решението, преди другите запори. Удръжките се превеждат на съдебния изпълнител с изплащането на заплатите.
          </Explain>
        </div>
      </div>
    </>
  );
}
