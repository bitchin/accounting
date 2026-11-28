import Link from "next/link";
import { ArrowLeft, CalendarClock, Pause, Play, Repeat } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { templates } from "@/lib/ledger";
import { dueItems, listSchedules } from "@/lib/recurring";
import { deleteSchedule, postDue, saveJournalSchedule, skipDue, toggleSchedule } from "@/lib/recurring-actions";
import { money, todayIso } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";
const dmy = (d: string) => d.split("-").reverse().join(".");

export default async function Recurring({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; deleted?: string; posted?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const today = todayIso();
  const [{ js, is }, due, tpls] = await Promise.all([listSchedules(pg), dueItems(pg, today), templates()]);
  const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50";
  return (
    <>
      <Link href="/ledger/new" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Ръчно контиране</Link>
      <PageHeader title="Повтарящи се записи" subtitle="Наем, абонаменти, лизинг, начисления и фактури, които се повтарят всеки месец" />
      <Notice err={sp.err} ok={(sp.saved && "Графикът е запазен.") || (sp.deleted && "Графикът е изтрит.") || (sp.posted && `Осчетоводени: ${sp.posted}.`)} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-semibold"><CalendarClock size={18} className="text-amber-600" />Дължими до днес</h2>
              {due.length > 0 && <form action={postDue}><button className="h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Осчетоводи всички дължими ({due.length})</button></form>}
            </div>
            {due.length === 0 ? <p className="mt-2 text-sm text-slate-500">Няма чакащи записи. Всичко по графиците е осчетоводено.</p> : (
              <ul className="mt-3 divide-y divide-slate-100">
                {due.map((d) => (
                  <li key={`${d.kind}${d.id}${d.date}`} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                    <span className="w-24 shrink-0 tabular-nums text-slate-500">{dmy(d.date)}</span>
                    <span className="min-w-0 flex-1 truncate">{d.kind === "invoice" && <Badge tone="sky">Фактура</Badge>} {d.label}</span>
                    <span className="tabular-nums font-medium">{money(d.amount)}</span>
                    <form action={postDue}><input type="hidden" name="kind" value={d.kind} /><input type="hidden" name="id" value={d.id} /><input type="hidden" name="date" value={d.date} /><button className={btn}>Осчетоводи</button></form>
                    <form action={skipDue}><input type="hidden" name="kind" value={d.kind} /><input type="hidden" name="id" value={d.id} /><input type="hidden" name="date" value={d.date} /><button className="h-9 px-2 text-sm text-slate-500 hover:underline">Пропусни</button></form>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="divide-y divide-slate-100">
            <h2 className="p-5 pb-3 font-semibold">Графици</h2>
            {js.length + is.length === 0 && <p className="px-5 pb-5 text-sm text-slate-500">Все още няма графици. Добавете от шаблон вдясно или от страницата на издадена фактура („Повтаряй всеки месец“).</p>}
            {[...js.map((s) => ({ kind: "journal" as const, id: s.id, title: s.note || s.name, sub: `Шаблон „${s.name}“`, amount: s.amount ?? s.lines.reduce((t, l) => t + l.debit, 0), day: s.day, start: s.start_date, end: s.end_date, active: s.active, href: null as string | null })),
              ...is.map((s) => ({ kind: "invoice" as const, id: s.id, title: `${s.party}: ${s.description}`, sub: `По образец на фактура № ${s.number}, падеж ${s.due_days} дни`, amount: s.total, day: s.day, start: s.start_date, end: s.end_date, active: s.active, href: `/invoices/${s.invoice_id}` }))].map((s) => (
              <div key={s.kind + s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <Repeat size={18} className={s.active ? "text-emerald-600" : "text-slate-300"} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.href ? <Link href={s.href} className="hover:underline">{s.title}</Link> : s.title} {!s.active && <Badge>спрян</Badge>}</p>
                  <p className="text-sm text-slate-500">{s.sub} · всеки месец на {s.day}-о число · от {dmy(s.start)}{s.end ? ` до ${dmy(s.end)}` : ""}</p>
                </div>
                <span className="tabular-nums font-medium">{money(s.amount)}</span>
                <form action={toggleSchedule}><input type="hidden" name="kind" value={s.kind} /><input type="hidden" name="id" value={s.id} />
                  <button className={btn}>{s.active ? <><Pause size={14} />Спри</> : <><Play size={14} />Пусни</>}</button></form>
                <ConfirmDelete small action={deleteSchedule} fields={{ kind: s.kind, id: s.id }} label="Изтрий графика" warning="Изтриване на графика? Вече осчетоводените записи остават." />
              </div>
            ))}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Нов график от шаблон</h2>
            {tpls.length === 0 ? <p className="mt-2 text-sm text-slate-600">Първо направете ръчен запис и отметнете „Запази и като шаблон“. <Link href="/ledger/new" className="font-medium text-emerald-700 hover:underline">Към ръчното контиране</Link></p> : (
              <form action={saveJournalSchedule} className="mt-3 space-y-3">
                <label className="block text-sm">Шаблон
                  <select name="template_id" required className={input + " mt-1"}>{tpls.map((t) => <option key={t.id} value={t.id}>{t.name} · {money(t.lines.reduce((s, l) => s + l.debit, 0))}</option>)}</select></label>
                <label className="block text-sm">Основание в записа (по желание)<input name="note" placeholder="напр. Наем офис" className={input + " mt-1"} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-sm">Число от месеца<input name="day" type="number" min={1} max={31} defaultValue={1} className={input + " mt-1"} /></label>
                  <label className="text-sm">Сума, € <span className="text-slate-400">(по желание)</span><input name="amount" inputMode="decimal" placeholder="като в шаблона" className={input + " mt-1"} /></label>
                  <label className="text-sm">От<DateInput name="start_date" required defaultValue={today} className={input + " mt-1"} /></label>
                  <label className="text-sm">До <span className="text-slate-400">(по желание)</span><DateInput name="end_date" className={input + " mt-1"} /></label>
                </div>
                <button className="h-11 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Добави графика</button>
              </form>
            )}
          </Card>
          <Explain title="Как работи">
            Всеки месец на избраното число записът става „дължим“ и се появява в задачите на началната страница. С един клик се осчетоводяват всички. Ако въведете друга сума, редовете на шаблона се преизчисляват пропорционално. Издадена фактура се повтаря от нейната страница: всеки месец се издава нова с нов номер и същите редове.
          </Explain>
        </div>
      </div>
    </>
  );
}
