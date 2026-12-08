import Link from "next/link";
import { BellRing, CalendarPlus, CheckCircle2, Mail, Plus, Repeat as RepeatIcon } from "lucide-react";
import { Badge, Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import DeviceNotify from "@/components/DeviceNotify";
import { db } from "@/lib/db";
import { REPEAT_LABEL, listTasks, notices, type Task } from "@/lib/tasks";
import { deleteTask, doneTask, reopenTask, saveReminders, saveTask, testReminder } from "@/lib/tasks-actions";
import { mailConfigured } from "@/lib/mail";
import { addDaysIso, todayIso } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const dmy = (d: string) => d.split("-").reverse().join(".");
const days = (d: string) => Math.round((new Date(d + "T00:00:00Z").getTime() - new Date(todayIso() + "T00:00:00Z").getTime()) / 864e5);
const left = (d: string) => { const n = days(d); return n < 0 ? `просрочено с ${-n} дни` : n === 0 ? "днес" : n === 1 ? "утре" : `след ${n} дни`; };

type SP = { err?: string; saved?: string; done?: string; deleted?: string; test?: string; edit?: string; new?: string; title?: string; due?: string; href?: string };

export default async function Tasks({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const pg = await db();
  const [tasks, list] = await Promise.all([listTasks(pg), notices(pg)]);
  const rs = (await pg.query<{ email_on: boolean; email: string; last_sent: string | null }>("select email_on, email, last_sent::text from reminder_settings where id=1")).rows[0];
  const companyEmail = (await pg.query<{ email: string }>("select email from settings where id=1")).rows[0]?.email ?? "";
  const today = todayIso(), week = addDaysIso(today, 7);
  const open = tasks.filter((t) => !t.done_at);
  const groups: [string, Task[], string][] = [
    ["Просрочени", open.filter((t) => t.due < today), "rose"],
    ["Днес и тази седмица", open.filter((t) => t.due >= today && t.due <= week), "amber"],
    ["По-нататък", open.filter((t) => t.due > week), "slate"],
  ];
  const doneList = tasks.filter((t) => t.done_at).slice(0, 10);
  const edit = sp.edit ? tasks.find((t) => t.id === Number(sp.edit)) : undefined;
  const deadlines = list.filter((n) => n.source !== "task");

  return (
    <>
      <PageHeader title="Задачи и напомняния" subtitle="Вашите задачи със срок и всички срокове към НАП и НОИ на едно място" />
      <Notice err={sp.err} ok={(sp.saved && "Запазено.") || (sp.done && "Отбелязано като свършено.") || (sp.deleted && "Задачата е изтрита.") || (sp.test && "Пробното напомняне е изпратено.")} />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile tone="rose" label="Просрочени" value={String(groups[0][1].length + deadlines.filter((d) => d.level === "overdue").length)} hint="задачи и срокове" />
        <StatTile tone="amber" label="Тази седмица" value={String(groups[1][1].length)} hint="ваши задачи" />
        <StatTile tone="sky" label="Срокове към НАП/НОИ" value={String(deadlines.length)} hint="в следващите 7 дни" />
        <StatTile tone="emerald" label="Свършени" value={String(tasks.filter((t) => t.done_at || t.last_done).length)} hint="отбелязани досега" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          {deadlines.length > 0 && (
            <Card className="relative overflow-hidden p-5">
              <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rose-400 to-pink-400" />
              <h2 className="font-semibold">Срокове, които наближават</h2>
              <p className="mt-0.5 text-sm text-slate-500">Програмата ги следи сама. Изчезват, когато свършите съответното действие.</p>
              <ul className="mt-3 divide-y divide-slate-100">
                {deadlines.map((d) => (
                  <li key={d.key}><Link href={d.href} className="flex items-center gap-3 py-2.5 hover:text-rose-800">
                    <span className="min-w-0 flex-1"><span className="block font-medium">{d.title}</span><span className="block text-sm text-slate-500">{d.detail}</span></span>
                    {d.due && <Badge tone={d.level === "overdue" ? "red" : d.level === "today" ? "amber" : "slate"}>{dmy(d.due).slice(0, 5)} · {left(d.due)}</Badge>}
                  </Link></li>
                ))}
              </ul>
            </Card>
          )}

          {groups.map(([label, items, tone]) => items.length > 0 && (
            <section key={label}>
              <h2 className={cx("mb-2 px-1 text-sm font-semibold uppercase tracking-wide", tone === "rose" ? "text-rose-700" : tone === "amber" ? "text-amber-700" : "text-slate-500")}>{label}</h2>
              <Card className="divide-y divide-slate-100">
                {items.map((t) => <TaskRow key={t.id} t={t} />)}
              </Card>
            </section>
          ))}
          {open.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма отворени задачи. Добавете нова отдясно.</Card>}

          {doneList.length > 0 && (
            <details className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
              <summary className="cursor-pointer text-sm font-semibold text-slate-600">Свършени ({doneList.length})</summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {doneList.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                    <CheckCircle2 size={16} className="shrink-0 text-emerald-600" /><span className="min-w-0 flex-1 truncate text-slate-500 line-through">{t.title}</span>
                    <form action={reopenTask}><input type="hidden" name="id" value={t.id} /><button className="text-xs font-medium text-slate-600 hover:underline">Отвори пак</button></form>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="space-y-6">
          <Card className="p-5" id="form">
            <h2 className="flex items-center gap-2 font-semibold">{edit ? "Промяна на задача" : <><Plus size={18} />Нова задача</>}</h2>
            <form action={saveTask} className="mt-3 space-y-3">
              {edit && <input type="hidden" name="id" value={edit.id} />}
              <label className="block text-sm">Какво трябва да се направи<input name="title" required defaultValue={edit?.title ?? sp.title ?? ""} placeholder="напр. Съберете бележките за гориво" className={input + " mt-1"} /></label>
              <label className="block text-sm">Бележка<textarea name="note" rows={2} defaultValue={edit?.note ?? ""} className={input + " mt-1 h-auto py-2"} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm">Срок<DateInput name="due" required defaultValue={edit?.due ?? sp.due ?? addDaysIso(today, 7)} className={input + " mt-1"} /></label>
                <label className="block text-sm">Напомни преди<select name="remind_days" defaultValue={edit?.remind_days ?? 3} className={input + " mt-1"}>{[0, 1, 2, 3, 5, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 0 ? "в деня" : `${d} ${d === 1 ? "ден" : "дни"}`}</option>)}</select></label>
              </div>
              <label className="block text-sm">Повтаряне<select name="repeat" defaultValue={edit?.repeat ?? "none"} className={input + " mt-1"}>{Object.entries(REPEAT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="block text-sm">Връзка към страница (по желание)<input name="href" defaultValue={edit?.href ?? sp.href ?? ""} placeholder="напр. /bank/import" className={input + " mt-1"} /></label>
              <div className="flex gap-2">
                <button className="h-11 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">{edit ? "Запази" : "Добави"}</button>
                {edit && <Link href="/tasks" className="inline-flex h-11 items-center rounded-xl px-4 text-sm font-medium ring-1 ring-slate-200">Отказ</Link>}
              </div>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><BellRing size={18} className="text-amber-600" />Известия на това устройство</h2>
            <p className="mt-1 text-sm text-slate-600">Телефонът или компютърът ще показва известие за просрочените и днешните задачи, когато отворите програмата.</p>
            <DeviceNotify items={list.filter((n) => n.level !== "soon").map((n) => ({ title: n.title, href: n.href }))} />
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Mail size={18} className="text-sky-600" />Напомняне по имейл</h2>
            <p className="mt-1 text-sm text-slate-600">Всяка сутрин след 8:00 изпращаме писмо със задачите и сроковете, които наближават. Ако няма нищо, писмо не идва.</p>
            <form action={saveReminders} className="mt-3 space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="email_on" defaultChecked={rs.email_on} className="h-4 w-4" />Изпращай ми напомняния</label>
              <input name="email" type="email" defaultValue={rs.email || companyEmail} placeholder="имейл" aria-label="Имейл за напомнянията" className={input} />
              <button className="h-10 w-full rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
            </form>
            {mailConfigured() ? (
              <form action={testReminder} className="mt-2"><button className="text-sm font-medium text-sky-700 hover:underline">Изпрати пробно напомняне сега</button></form>
            ) : <p className="mt-2 text-xs text-amber-700">Изпращането на имейли още не е настроено (SMTP в .env.local). Дотогава използвайте известията и календара.</p>}
            {rs.last_sent && <p className="mt-2 text-xs text-slate-500">Последно изпратено: {dmy(rs.last_sent)}</p>}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><CalendarPlus size={18} className="text-violet-600" />В календара на телефона</h2>
            <p className="mt-1 text-sm text-slate-600">Абонирайте календара (Google, Apple, Outlook) и сроковете и задачите ще излизат там с напомняне.</p>
            <a href="/firm/calendar.ics" className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><CalendarPlus size={16} />Свали календара (.ics)</a>
          </Card>

          <Explain title="Как работят напомнянията">
            Задачите с повторение (например „всеки месец до 5-о“) след „Свършено“ получават следващия срок сами. Сроковете към НАП и НОИ програмата добавя сама от документите и заплатите. Известие идва толкова дни преди срока, колкото сте избрали.
          </Explain>
        </div>
      </div>
    </>
  );
}

function TaskRow({ t }: { t: Task }) {
  const n = days(t.due);
  const actions: RowAction[] = [
    ...(t.href ? [{ label: "Отвори", href: t.href, icon: "view" as const }] : []),
    { label: "Промени", href: `/tasks?edit=${t.id}#form`, icon: "edit" },
    { label: "Изтрий", action: deleteTask, fields: { id: t.id }, danger: true, confirm: t.repeat !== "none" ? "Задачата и всички следващи повторения ще се изтрият." : "Задачата ще се изтрие." },
  ];
  return (
    <div className="flex items-center gap-3 p-4">
      <form action={doneTask}>
        <input type="hidden" name="id" value={t.id} />
        <button title="Свършено" aria-label={`Свършено: ${t.title}`} className="grid h-8 w-8 place-items-center rounded-full text-slate-300 ring-1 ring-slate-300 transition hover:bg-emerald-50 hover:text-emerald-600 hover:ring-emerald-400"><CheckCircle2 size={18} /></button>
      </form>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t.href ? <Link href={t.href} className="hover:underline">{t.title}</Link> : t.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
          <span>до {dmy(t.due)}</span>
          {t.repeat !== "none" && <span className="inline-flex items-center gap-1"><RepeatIcon size={12} />{REPEAT_LABEL[t.repeat].toLowerCase()}</span>}
          {t.note && <span className="break-words">· {t.note}</span>}
        </p>
      </div>
      <Badge tone={n < 0 ? "red" : n <= 1 ? "amber" : n <= 7 ? "sky" : "slate"}>{left(t.due)}</Badge>
      <RowMenu actions={actions} label={`Действия за ${t.title}`} />
    </div>
  );
}
