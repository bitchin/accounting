"use server";
// Действия на счетоводителя: сторно, масови корекции, сверки с банка и контрагенти.
import type { Transaction } from "@electric-sql/pglite";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { assertOpen, audit, db, lockedUntil, post, vatLocked } from "./db";
import { stornoLines, transferLines, type StornoMode } from "./acc-core";
import { bulkFind, EDITABLE_TYPES, ensureAccTools, entryParty, type BulkFilter } from "./acc-tools";
import { userMessage } from "./user-error";
import { safeLocalPath } from "./security-policy";
import { openVatMonth } from "./places";

type Tx = Pick<Transaction, "query">;
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const toCents = (v: string) => Math.round(parseFloat(String(v || "0").replace(/\s/g, "").replace(",", ".")) * 100);
const safe = safeLocalPath;
const go = (url: string, q: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}${q}`);
const msg = (e: unknown) => userMessage((e as { digest?: string }).digest) ?? (e as Error).message;
const dmy = (d: string) => d.split("-").reverse().join(".");

/** Сторнира един запис в транзакцията. Връща номера на сторно записа. */
async function stornoOne(t: Tx, id: number, date: string, mode: StornoMode, reason: string): Promise<number> {
  const e = (await t.query<{ id: number; date: string; doc_type: string; doc_no: string | null; description: string; reverses_id: number | null }>(
    "select id, date::text, doc_type, doc_no, description, reverses_id from journal where id=$1", [id])).rows[0];
  if (!e) throw new Error(`Запис № ${id} не съществува.`);
  if (e.doc_type === "storno") throw new Error(`Запис № ${id} е сторно. Сторно на сторно не се прави: изтрийте сторно записа, ако е грешен.`);
  const done = (await t.query<{ id: number }>("select id from journal where reverses_id=$1", [id])).rows[0];
  if (done) throw new Error(`Запис № ${id} вече е сторниран със запис № ${done.id}.`);
  const lines = (await t.query<{ account: string; debit: number; credit: number }>("select account, debit, credit from journal_lines where entry_id=$1 order by id", [id])).rows;
  if (!lines.length) throw new Error(`Запис № ${id} няма редове.`);
  if (date < e.date) throw new Error(`Сторното не може да е с дата преди записа (${dmy(e.date)}).`);
  if (lines.some((l) => l.account.startsWith("453")) && await vatLocked(t, date))
    throw new Error(`Записът засяга ДДС (сметки 453), а месецът на сторното (${date.slice(5, 7)}.${date.slice(0, 4)}) е приключен по ДДС. Изберете дата в отворен месец.`);
  const party = await entryParty(t, id);
  await post(t, date, "storno", id, `Сторно на запис № ${id}${reason ? `: ${reason}` : ""} (${e.description})`.slice(0, 500), stornoLines(lines, mode));
  const sid = (await t.query<{ id: number }>("select max(id) id from journal where doc_type='storno' and doc_id=$1", [id])).rows[0].id;
  await t.query("update journal set reverses_id=$2, doc_no=$3, party_id=$4 where id=$1", [sid, id, e.doc_no, party]);
  await audit(t, "storno", "entry", id, { storno_id: sid, date, mode, reason });
  return sid;
}

/** Сторно на запис от страницата на записа. */
export async function stornoEntry(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const date = str(fd.get("date")), mode: StornoMode = fd.get("mode") === "black" ? "black" : "red", reason = str(fd.get("reason"));
  const back = `/ledger/entry/${id}`;
  if (!isDate(date)) go(back, `err=${encodeURIComponent("Изберете дата на сторното.")}`);
  const pg = await db();
  await ensureAccTools(pg);
  let sid = 0;
  try { await pg.transaction(async (t) => { sid = await stornoOne(t, id, date, mode, reason); }); }
  catch (e) { go(back, `err=${encodeURIComponent(msg(e))}`); }
  revalidatePath("/", "layout");
  redirect(fd.get("then") === "copy" ? `/ledger/new?copy=${id}&storno=${sid}` : `/ledger/entry/${sid}?saved=1`);
}

/** Изтрива сторно запис (оригиналът отново е в сила). */
export async function deleteStorno(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  const e = (await pg.query<{ date: string; doc_type: string; reverses_id: number | null }>("select date::text, doc_type, reverses_id from journal where id=$1", [id])).rows[0];
  if (!e || e.doc_type !== "storno") redirect("/ledger?tab=journal");
  try {
    await assertOpen(pg, e.date);
    const vat = (await pg.query("select 1 from journal_lines where entry_id=$1 and account like '453%'", [id])).rows.length > 0;
    if (vat && await vatLocked(pg, e.date)) throw new Error(`Сторното засяга ДДС в приключен месец. ${openVatMonth(e.date).replace(/^п/, "П")}.`);
  } catch (er) { go(`/ledger/entry/${id}`, `err=${encodeURIComponent(msg(er))}`); }
  await pg.query("delete from journal where id=$1", [id]);
  await audit(pg, "delete", "storno", id, { date: e.date, reverses: e.reverses_id });
  revalidatePath("/", "layout");
  redirect(e.reverses_id ? `/ledger/entry/${e.reverses_id}?saved=1` : "/ledger?tab=journal&deleted=1");
}

// ---------------- Масови корекции ----------------

function readFilter(fd: FormData): BulkFilter {
  return { from: str(fd.get("from")), to: str(fd.get("to")), account: str(fd.get("account")), sub: fd.get("sub") === "1", doc: str(fd.get("doc")), q: str(fd.get("q")) };
}
const filterQs = (f: BulkFilter) => new URLSearchParams({ from: f.from, to: f.to, account: f.account, ...(f.sub ? { sub: "1" } : {}), doc: f.doc, q: f.q }).toString();

/** Проверява, че датите на всички засегнати записи са в отворен период и (ако е нужно) в отворен месец по ДДС. */
async function assertDatesOpen(t: Tx, dates: string[], vat: boolean) {
  const lu = await lockedUntil(t);
  const locked = dates.filter((d) => lu && d <= lu);
  if (locked.length) throw new Error(`${locked.length} от записите са в заключения период до ${dmy(lu!)}. Стеснете периода или използвайте „Прехвърли с коригиращ запис“ с дата след заключването.`);
  if (vat) for (const d of [...new Set(dates.map((x) => x.slice(0, 7)))]) if (await vatLocked(t, d + "-01"))
    throw new Error(`Корекцията засяга сметки 453, а ${d.slice(5)}.${d.slice(0, 4)} е приключен по ДДС. Изключете този месец от периода.`);
}

/** Прехвърля сбора на намерените редове към друга сметка с един ръчен запис (оригиналите не се пипат). */
export async function bulkTransfer(fd: FormData) {
  await requireRole("accountant");
  const f = readFilter(fd), target = str(fd.get("target")), date = str(fd.get("date")), note = str(fd.get("note"));
  const back = `/ledger/bulk?${filterQs(f)}`;
  if (!f.account) go(back, `err=${encodeURIComponent("За прехвърляне изберете една сметка във филтъра.")}`);
  if (!isDate(date)) go(back, `err=${encodeURIComponent("Изберете дата на коригиращия запис.")}`);
  const pg = await db();
  let id = 0;
  try {
    await pg.transaction(async (t) => {
      if (!(await t.query("select 1 from accounts where code=$1", [target])).rows.length) throw new Error(`Сметка „${target}“ не съществува.`);
      const rows = await bulkFind(f, t);
      const byAcc = new Map<string, number>();
      for (const r of rows) byAcc.set(r.account, (byAcc.get(r.account) ?? 0) + r.debit - r.credit);
      const lines = [...byAcc.entries()].filter(([a]) => a !== target).flatMap(([a, net]) => transferLines(a, target, net));
      // редовете към целевата сметка се сливат в един
      const tgt = lines.filter((l) => l[0] === target).reduce((s, l) => s + l[1] - l[2], 0);
      const merged: [string, number, number][] = [...lines.filter((l) => l[0] !== target), ...(tgt ? [[target, Math.max(tgt, 0), Math.max(-tgt, 0)] as [string, number, number]] : [])];
      if (merged.length < 2) throw new Error("Няма сума за прехвърляне: сборът на намерените редове е нула или вече са по целевата сметка.");
      if ((target.startsWith("453") || [...byAcc.keys()].some((a) => a.startsWith("453"))) && await vatLocked(t, date)) throw new Error("Месецът на записа е приключен по ДДС, а корекцията засяга 453.");
      await post(t, date, "manual", null, (note || `Прехвърляне от ${[...byAcc.keys()].join(", ")} към ${target}`).slice(0, 500), merged);
      id = (await t.query<{ id: number }>("select max(id) id from journal where doc_type='manual'")).rows[0].id;
      await t.query("update journal set doc_id=id where id=$1", [id]);
      await audit(t, "bulk_transfer", "entry", id, { filter: f, target, lines: rows.length });
    });
  } catch (e) { go(back, `err=${encodeURIComponent(msg(e))}`); }
  revalidatePath("/", "layout");
  redirect(`/ledger/entry/${id}?saved=1`);
}

/** Сменя сметката в намерените редове на ръчни записи, сторно и начални салда. Редовете от документи се пропускат. */
export async function bulkChangeAccount(fd: FormData) {
  await requireRole("accountant");
  const f = readFilter(fd), target = str(fd.get("target"));
  const back = `/ledger/bulk?${filterQs(f)}`;
  const pg = await db();
  let n = 0, skipped = 0;
  try {
    await pg.transaction(async (t) => {
      if (!(await t.query("select 1 from accounts where code=$1", [target])).rows.length) throw new Error(`Сметка „${target}“ не съществува.`);
      const rows = await bulkFind(f, t);
      const ok = rows.filter((r) => EDITABLE_TYPES.includes(r.doc_type) && r.account !== target);
      skipped = rows.filter((r) => !EDITABLE_TYPES.includes(r.doc_type)).length;
      if (!ok.length) throw new Error(skipped ? `Всички ${skipped} реда са от документи (фактури, плащания, заплати). Те се осчетоводяват от документа и промяна тук би се загубила. Използвайте „Прехвърли с коригиращ запис“.` : "Няма редове за промяна.");
      await assertDatesOpen(t, ok.map((r) => r.date), target.startsWith("453") || ok.some((r) => r.account.startsWith("453")));
      await t.query("update journal_lines set account=$1 where id = any($2::int[])", [target, ok.map((r) => r.line_id)]);
      n = ok.length;
      await audit(t, "bulk_account", "journal_lines", null, { filter: f, target, lines: ok.map((r) => [r.line_id, r.account]) });
    });
  } catch (e) { go(back, `err=${encodeURIComponent(msg(e))}`); }
  revalidatePath("/", "layout");
  go(back.replace(/account=[^&]*/, `account=${encodeURIComponent(target)}`), `done=${encodeURIComponent(`Сметката е сменена в ${n} реда.${skipped ? ` Пропуснати ${skipped} реда от документи.` : ""}`)}`);
}

/** Сторнира всички намерени записи (без вече сторнираните и самите сторно записи). */
export async function bulkStorno(fd: FormData) {
  await requireRole("accountant");
  const f = readFilter(fd), mode: StornoMode = fd.get("mode") === "black" ? "black" : "red", reason = str(fd.get("reason"));
  const same = fd.get("when") !== "date", date = str(fd.get("date"));
  const back = `/ledger/bulk?${filterQs(f)}`;
  if (!same && !isDate(date)) go(back, `err=${encodeURIComponent("Изберете дата на сторното.")}`);
  const pg = await db();
  await ensureAccTools(pg);
  let n = 0, skipped = 0;
  try {
    await pg.transaction(async (t) => {
      const rows = await bulkFind(f, t);
      const ids = [...new Map(rows.filter((r) => r.doc_type !== "storno" && !r.reversed).map((r) => [r.entry_id, r.date])).entries()];
      skipped = new Set(rows.map((r) => r.entry_id)).size - ids.length;
      if (!ids.length) throw new Error("Няма записи за сторниране (вече са сторнирани или са сторно).");
      if (ids.length > 300) throw new Error(`Намерени са ${ids.length} записа. Стеснете филтъра до 300 записа наведнъж.`);
      for (const [id, d] of ids) { await stornoOne(t, id, same ? d : date, mode, reason); n++; }
    });
  } catch (e) { go(back, `err=${encodeURIComponent(msg(e))}`); }
  revalidatePath("/", "layout");
  go(back, `done=${encodeURIComponent(`Сторнирани ${n} записа.${skipped ? ` Пропуснати ${skipped} (вече сторнирани или сторно).` : ""}`)}`);
}

// ---------------- Сверки ----------------

/** Записва сверка на банкова сметка или каса с извлечението / касовата наличност. */
export async function saveBankRecon(fd: FormData) {
  const { user } = await requireRole("accountant");
  const account = str(fd.get("account")), date = str(fd.get("date")), note = str(fd.get("note"));
  const statement = toCents(str(fd.get("statement")));
  const back = safe(str(fd.get("back")), "/ledger/recon?tab=bank");
  if (!isDate(date)) go(back, `err=${encodeURIComponent("Изберете дата.")}`);
  if (!Number.isFinite(statement)) go(back, `err=${encodeURIComponent("Въведете салдото от извлечението.")}`);
  const pg = await db();
  await ensureAccTools(pg);
  const ledger = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account=$1 and j.date <= $2", [account, date])).rows[0].s);
  const id = (await pg.query<{ id: number }>(`insert into bank_recons (account, date, statement, ledger, note, "user") values ($1,$2,$3,$4,$5,$6) returning id`, [account, date, statement, ledger, note, user.username])).rows[0].id;
  await audit(pg, "recon", "bank", id, { account, date, statement, ledger });
  revalidatePath("/ledger/recon");
  go(back, statement === ledger ? `ok=${encodeURIComponent("Сверено: салдото съвпада с извлечението.")}` : `diff=${id}`);
}

export async function deleteBankRecon(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAccTools(pg);
  await pg.query("delete from bank_recons where id=$1", [Number(fd.get("id"))]);
  revalidatePath("/ledger/recon");
  redirect(safe(str(fd.get("back")), "/ledger/recon?tab=bank"));
}

/** Записва изпратено потвърдително писмо или отговора на контрагента. */
export async function saveConfirm(fd: FormData) {
  await requireRole("accountant");
  const partyId = Number(fd.get("party_id")), asOf = str(fd.get("as_of"));
  const back = safe(str(fd.get("back")), "/ledger/recon?tab=parties");
  if (!isDate(asOf)) go(back, `err=${encodeURIComponent("Липсва дата на сверката.")}`);
  const answer = ["agree", "disagree"].includes(str(fd.get("answer"))) ? str(fd.get("answer")) : null;
  const their = str(fd.get("their_amount")) ? toCents(str(fd.get("their_amount"))) : null;
  const sent = str(fd.get("sent_on")) || null;
  const pg = await db();
  await ensureAccTools(pg);
  const cur = (await pg.query<{ id: number }>("select id from party_confirms where party_id=$1 and as_of=$2 order by id desc limit 1", [partyId, asOf])).rows[0];
  const vals = [Number(fd.get("receivable")) || 0, Number(fd.get("payable")) || 0, sent, answer, their, str(fd.get("note"))];
  if (cur) await pg.query("update party_confirms set receivable=$2, payable=$3, sent_on=coalesce($4, sent_on), answer=$5, their_amount=$6, note=$7 where id=$1", [cur.id, ...vals]);
  else await pg.query("insert into party_confirms (party_id, as_of, receivable, payable, sent_on, answer, their_amount, note) values ($1,$2,$3,$4,$5,$6,$7,$8)", [partyId, asOf, ...vals]);
  await audit(pg, "confirm", "party", partyId, { asOf, answer, their });
  revalidatePath("/ledger/recon");
  go(back, `ok=${encodeURIComponent("Сверката с контрагента е записана.")}`);
}

export async function deleteConfirm(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAccTools(pg);
  await pg.query("delete from party_confirms where id=$1", [Number(fd.get("id"))]);
  revalidatePath("/ledger/recon");
  redirect(safe(str(fd.get("back")), "/ledger/recon?tab=parties"));
}
