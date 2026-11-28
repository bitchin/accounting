// Задачи със срок и повторение, известия и дневно напомняне по имейл
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { addDaysIso, todayIso } from "./format";

type Q = PGlite | Transaction;
export type Repeat = "none" | "weekly" | "monthly" | "quarterly" | "yearly";
export const REPEAT_LABEL: Record<Repeat, string> = { none: "Еднократно", weekly: "Всяка седмица", monthly: "Всеки месец", quarterly: "Всяко тримесечие", yearly: "Всяка година" };
export type Task = { id: number; title: string; note: string; due: string; repeat: Repeat; remind_days: number; done_at: string | null; last_done: string | null; href: string };

const DDL = `
create table if not exists tasks (id serial primary key, title text not null, note text not null default '', due date not null,
  repeat text not null default 'none', remind_days int not null default 3, done_at date, last_done date, href text not null default '', created_at timestamptz default now());
create table if not exists reminder_settings (id int primary key default 1, email_on boolean not null default false, email text not null default '',
  last_sent date, seeded boolean not null default false);
`;

const pad = (n: number) => String(n).padStart(2, "0");
function inMonth(y: number, m: number, day: number) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}
/** Следващият срок след date за даденото повторение (запазва деня от месеца). */
export function nextDue(date: string, repeat: Repeat): string {
  const [y, m, d] = date.split("-").map(Number);
  if (repeat === "weekly") return addDaysIso(date, 7);
  const add = repeat === "monthly" ? 1 : repeat === "quarterly" ? 3 : repeat === "yearly" ? 12 : 0;
  const t = new Date(Date.UTC(y, m - 1 + add, 1));
  return inMonth(t.getUTCFullYear(), t.getUTCMonth() + 1, d);
}

const ready = new WeakSet<object>();
export async function ensureTasks(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(DDL);
  await pg.query("insert into reminder_settings (id) values (1) on conflict do nothing");
  const s = (await pg.query<{ seeded: boolean }>("select seeded from reminder_settings where id=1")).rows[0];
  if (!s.seeded) {
    // напомняния по подразбиране: събиране на документите, банка, отсъствия, инвентаризация
    const today = todayIso(), [y, m] = today.split("-").map(Number);
    const next = (day: number) => { const d = inMonth(y, m, day); return d >= today ? d : nextDue(d, "monthly"); };
    const defaults: [string, string, string, Repeat, number, string][] = [
      ["Съберете фактурите и касовите бележки за изминалия месец", "Всички получени и издадени фактури, бележки, договори. Качете ги в „Моят месец“.", next(5), "monthly", 3, "/simple"],
      ["Качете извлечението от банката", "Свалете извлечението за изминалия месец от онлайн банкирането (MT940, camt.053 или CSV).", next(5), "monthly", 2, "/bank/import"],
      ["Отбележете отпуските и болничните за месеца", "Програмата приема, че всички са били на работа. Въведете само отсъствията.", next(27), "monthly", 3, "/simple#people"],
      ["Проверете кои клиенти не са платили", "Изпратете напомняне на длъжниците.", next(15), "monthly", 2, "/debtors"],
      ["Годишна инвентаризация на склада и активите", "Преброяване на стоките, материалите и дълготрайните активи към 31 декември.", `${y}-12-31`, "yearly", 14, "/stock/inventory"],
    ];
    for (const t of defaults) await pg.query("insert into tasks (title, note, due, repeat, remind_days, href) values ($1,$2,$3,$4,$5,$6)", t);
    await pg.query("update reminder_settings set seeded=true where id=1");
  }
  ready.add(pg);
}

export async function listTasks(pg: Q): Promise<Task[]> {
  await ensureTasks(pg);
  return (await pg.query<Task>("select id, title, note, due::text, repeat, remind_days, done_at::text, last_done::text, href from tasks order by done_at nulls first, due, id")).rows;
}

/** Отбелязва задачата за свършена; повтарящата се получава следващ срок. */
export async function completeTask(pg: Q, id: number) {
  await ensureTasks(pg);
  const t = (await pg.query<{ due: string; repeat: Repeat }>("select due::text, repeat from tasks where id=$1", [id])).rows[0];
  if (!t) return;
  if (t.repeat === "none") await pg.query("update tasks set done_at=$2 where id=$1", [id, todayIso()]);
  else {
    let d = nextDue(t.due, t.repeat);
    while (d < todayIso() && t.repeat !== "yearly") d = nextDue(d, t.repeat); // пропуснати периоди: към следващия бъдещ срок
    await pg.query("update tasks set due=$2, last_done=$3 where id=$1", [id, d, todayIso()]);
  }
}

export type Notice = { key: string; title: string; detail: string; due: string | null; href: string; level: "overdue" | "today" | "soon"; source: "task" | "deadline" | "guide" };

/** Всичко, за което трябва да напомним днес: задачи в периода за напомняне, срокове към НАП/НОИ, нужди от пътеводителя. */
export async function notices(pg: PGlite, entry?: import("./db").CompanyEntry, withGuide = true): Promise<Notice[]> {
  const today = todayIso();
  const level = (due: string | null): Notice["level"] => (!due ? "soon" : due < today ? "overdue" : due === today ? "today" : "soon");
  const out: Notice[] = [];
  for (const t of await listTasks(pg)) {
    if (t.done_at || t.due > addDaysIso(today, t.remind_days)) continue;
    out.push({ key: `t${t.id}`, title: t.title, detail: t.note, due: t.due, href: t.href || "/tasks", level: level(t.due), source: "task" });
  }
  const { companyDeadlines } = await import("./deadlines");
  if (!entry) {
    const { activeCompanyId, listCompanies } = await import("./db");
    const cid = await activeCompanyId().catch(() => "");
    entry = listCompanies().find((c) => c.id === cid);
  }
  if (entry) for (const d of await companyDeadlines(entry, today, 10, 7)) {
    if (d.done || d.kind === "task") continue;
    out.push({ key: `d${d.date}${d.title}`, title: d.title, detail: d.detail, due: d.date, href: d.href, level: level(d.date), source: "deadline" });
  }
  const { guideNeeds } = await import("./guide");
  for (const n of withGuide ? await guideNeeds().catch(() => []) : []) {
    if (n.level !== "urgent" || out.some((o) => o.title === n.title || o.href.split("?")[0] === n.href.split("?")[0])) continue;
    out.push({ key: `g${n.key}`, title: n.title, detail: n.why, due: n.due, href: n.href, level: level(n.due), source: "guide" });
  }
  const rank = { overdue: 0, today: 1, soon: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.due ?? "9").localeCompare(b.due ?? "9"));
}
