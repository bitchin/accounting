"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { activeCompanyId, audit, db, listCompanies } from "./db";
import { completeTask, ensureTasks, notices, type Repeat } from "./tasks";
import { digestText } from "./reminders";
import { mailConfigured, sendMail } from "./mail";
import { isLocalPath, safeLocalPath } from "./security-policy";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const REPEATS: Repeat[] = ["none", "weekly", "monthly", "quarterly", "yearly"];
const back = (err: string): never => redirect(`/tasks?err=${encodeURIComponent(err)}`);
const done = (q: string): never => { revalidatePath("/", "layout"); redirect(`/tasks?${q}`); };

function read(fd: FormData) {
  const title = str(fd.get("title")), due = str(fd.get("due"));
  if (!title) back("Напишете какво трябва да се направи.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) back("Изберете срок.");
  const repeat = (REPEATS.includes(str(fd.get("repeat")) as Repeat) ? str(fd.get("repeat")) : "none") as Repeat;
  const remind = Math.max(0, Math.min(60, Number(fd.get("remind_days")) || 0));
  const href = str(fd.get("href"));
  return { title: title.slice(0, 200), note: str(fd.get("note")).slice(0, 1000), due, repeat, remind, href: isLocalPath(href) ? href : "" };
}

export async function saveTask(fd: FormData) {
  await requireRole("viewer");
  const pg = await db();
  await ensureTasks(pg);
  const t = read(fd), id = Number(fd.get("id")) || 0;
  if (id) await pg.query("update tasks set title=$2, note=$3, due=$4, repeat=$5, remind_days=$6, href=$7, done_at=null where id=$1", [id, t.title, t.note, t.due, t.repeat, t.remind, t.href]);
  else await pg.query("insert into tasks (title, note, due, repeat, remind_days, href) values ($1,$2,$3,$4,$5,$6)", [t.title, t.note, t.due, t.repeat, t.remind, t.href]);
  await audit(pg, id ? "update" : "create", "task", id || null, { title: t.title, due: t.due });
  done("saved=1");
}

export async function doneTask(fd: FormData) {
  await requireRole("viewer");
  const pg = await db();
  await completeTask(pg, Number(fd.get("id")));
  const next = str(fd.get("next"));
  revalidatePath("/", "layout");
  redirect(safeLocalPath(next, "/tasks?done=1"));
}

export async function reopenTask(fd: FormData) {
  await requireRole("viewer");
  const pg = await db();
  await ensureTasks(pg);
  await pg.query("update tasks set done_at=null where id=$1", [Number(fd.get("id"))]);
  done("saved=1");
}

export async function deleteTask(fd: FormData) {
  await requireRole("viewer");
  const pg = await db();
  await ensureTasks(pg);
  await pg.query("delete from tasks where id=$1", [Number(fd.get("id"))]);
  done("deleted=1");
}

export async function saveReminders(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureTasks(pg);
  const email = str(fd.get("email")), on = fd.get("email_on") === "on";
  if (on && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back("Въведете валиден имейл за напомнянията.");
  await pg.query("update reminder_settings set email_on=$1, email=$2 where id=1", [on, email]);
  done("saved=1");
}

export async function testReminder() {
  await requireRole("accountant");
  if (!mailConfigured()) back("Изпращането на имейли не е настроено (SMTP_HOST в .env.local).");
  const pg = await db();
  await ensureTasks(pg);
  const s = (await pg.query<{ email: string }>("select email from reminder_settings where id=1")).rows[0];
  if (!s?.email) back("Първо запазете имейл за напомнянията.");
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid)!;
  const list = await notices(pg, c, false);
  const text = list.length ? await digestText(c.name, list) : `Здравейте,\n\nНапомнянията за ${c.name} работят. В момента няма задачи с наближаващ срок.\n`;
  try { await sendMail({ to: s.email, subject: `Пробно напомняне за ${c.name}`, text, html: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") }); }
  catch (e) { back(e instanceof Error ? e.message : String(e)); }
  done("test=1");
}
