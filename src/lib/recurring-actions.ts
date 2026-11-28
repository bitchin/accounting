"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db } from "./db";
import { todayIso } from "./format";
import { dueItems, ensureRecurring, runOne } from "./recurring";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };

export async function saveJournalSchedule(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureRecurring(pg);
  const tpl = Number(fd.get("template_id")), day = Number(fd.get("day")), start = str(fd.get("start_date")), end = str(fd.get("end_date"));
  const amount = cents(fd.get("amount"));
  if (!tpl) back("/ledger/recurring", "Изберете шаблон.");
  if (!(day >= 1 && day <= 31)) back("/ledger/recurring", "Денят от месеца трябва да е между 1 и 31.");
  if (!isDate(start)) back("/ledger/recurring", "Въведете начална дата.");
  if (end && (!isDate(end) || end < start)) back("/ledger/recurring", "Крайната дата трябва да е след началната.");
  if (amount < 0) back("/ledger/recurring", "Сумата не може да е отрицателна.");
  const id = (await pg.query<{ id: number }>("insert into journal_schedules (template_id, day, start_date, end_date, amount, note) values ($1,$2,$3,$4,$5,$6) returning id",
    [tpl, day, start, end || null, amount || null, str(fd.get("note")).slice(0, 200)])).rows[0].id;
  await audit(pg, "create", "journal_schedule", id, { tpl, day, start });
  done("/ledger/recurring?saved=1");
}

export async function saveInvoiceSchedule(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureRecurring(pg);
  const inv = Number(fd.get("invoice_id")), day = Number(fd.get("day")), start = str(fd.get("start_date")), end = str(fd.get("end_date"));
  const dueDays = Math.max(0, Math.min(180, Number(fd.get("due_days")) || 14));
  const url = `/invoices/${inv}`;
  const i = (await pg.query<{ kind: string; doc_type: string; date: string }>("select kind, doc_type, date::text from invoices where id=$1", [inv])).rows[0];
  if (!i || i.kind !== "out" || i.doc_type !== "invoice") back(url, "Повтаря се само издадена фактура.");
  if (!(day >= 1 && day <= 31)) back(url, "Денят от месеца трябва да е между 1 и 31.");
  if (!isDate(start) || start <= i.date) back(url, "Първата нова фактура трябва да е след датата на тази.");
  if (end && (!isDate(end) || end < start)) back(url, "Крайната дата трябва да е след началната.");
  const id = (await pg.query<{ id: number }>("insert into invoice_schedules (invoice_id, day, start_date, end_date, due_days) values ($1,$2,$3,$4,$5) returning id",
    [inv, day, start, end || null, dueDays])).rows[0].id;
  await audit(pg, "create", "invoice_schedule", id, { inv, day, start });
  done(`${url}?saved=recurring`);
}

export async function toggleSchedule(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureRecurring(pg);
  const table = str(fd.get("kind")) === "invoice" ? "invoice_schedules" : "journal_schedules";
  await pg.query(`update ${table} set active = not active where id=$1`, [Number(fd.get("id"))]);
  done("/ledger/recurring");
}

export async function deleteSchedule(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureRecurring(pg);
  const kind = str(fd.get("kind")) === "invoice" ? "invoice" : "journal";
  const id = Number(fd.get("id"));
  await pg.query(`delete from ${kind}_schedules where id=$1`, [id]);
  await audit(pg, "delete", `${kind}_schedule`, id);
  done("/ledger/recurring?deleted=1");
}

/** Пропуска една дата (записва я като изпълнена без документ). */
export async function skipDue(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureRecurring(pg);
  const kind = str(fd.get("kind")) === "invoice" ? "invoice" : "journal";
  await pg.query("insert into recurring_runs (kind, schedule_id, date, ref_id) values ($1,$2,$3,null) on conflict do nothing", [kind, Number(fd.get("id")), str(fd.get("date"))]);
  done("/ledger/recurring");
}

/** Осчетоводява всички дължими (или само избрания, ако има id и date). */
export async function postDue(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const only = fd.get("id") ? { kind: str(fd.get("kind")) === "invoice" ? "invoice" as const : "journal" as const, id: Number(fd.get("id")), date: str(fd.get("date")) } : null;
  const list = only ? [only] : await dueItems(pg, todayIso());
  let ok = 0;
  const errs: string[] = [];
  for (const it of list) {
    try {
      await pg.transaction(async (t) => { if (await runOne(t, it)) ok++; });
    } catch (e) { errs.push(`${it.date.split("-").reverse().join(".")}: ${(e as Error).message}`); }
  }
  revalidatePath("/", "layout");
  if (errs.length) back(`/ledger/recurring?posted=${ok}`, `Не са осчетоводени ${errs.length}: ${errs.slice(0, 3).join("; ")}`);
  redirect(`/ledger/recurring?posted=${ok}`);
}
