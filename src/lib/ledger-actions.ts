"use server";
import { money } from "./format";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertNotReversed, assertOpen, audit, db, post, vatLocked } from "./db";
import { setEntryCostCenter } from "./costcenters";
import { moveAttachments } from "./attachments";
import { openVatMonth } from "./places";

/** Грешката за заключен период като текст (за формите), или "". */
async function lockErr(t: Parameters<typeof assertOpen>[0], ...dates: (string | null | undefined)[]) {
  try { for (const d of dates) if (d) await assertOpen(t, d); return ""; } catch (e) { return (e as Error).message; }
}

export type FormState = { error?: string } | undefined;
type RawLine = { account: string; debit: string; credit: string };
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const toCents = (v: string) => Math.round(parseFloat(String(v || "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;

async function parseLines(fd: FormData): Promise<{ lines: [string, number, number][]; error?: string }> {
  let raw: RawLine[] = [];
  try { raw = JSON.parse(str(fd.get("lines")) || "[]"); } catch { return { lines: [], error: "Редовете не могат да се прочетат." }; }
  const lines: [string, number, number][] = [];
  const pg = await db();
  const known = new Set((await pg.query<{ code: string }>("select code from accounts")).rows.map((r) => r.code));
  for (const [i, r] of raw.entries()) {
    const acc = String(r.account ?? "").trim(), d = toCents(r.debit), c = toCents(r.credit);
    if (!acc && !d && !c) continue;
    if (!known.has(acc)) return { lines, error: `Ред ${i + 1}: сметка „${acc}“ не съществува в сметкоплана.` };
    if (d < 0 || c < 0) return { lines, error: `Ред ${i + 1}: сумите не може да са отрицателни.` };
    if ((d > 0) === (c > 0)) return { lines, error: `Ред ${i + 1}: попълнете или дебит, или кредит (не и двете).` };
    lines.push([acc, d, c]);
  }
  return { lines };
}

/** Ръчно контиране: нов или редактиран запис (doc_type 'manual'). */
export async function saveManual(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("accountant");
  const id = Number(fd.get("id")) || 0;
  const date = str(fd.get("date")), description = str(fd.get("description")), docNo = str(fd.get("doc_no"));
  const partyId = Number(fd.get("party_id")) || null;
  if (!date) return { error: "Въведете дата." };
  if (!description) return { error: "Въведете основание (описание) на записа." };
  const { lines, error } = await parseLines(fd);
  if (error) return { error };
  if (lines.length < 2) return { error: "Записът трябва да има поне един дебитен и един кредитен ред." };
  const d = lines.reduce((s, l) => s + l[1], 0), c = lines.reduce((s, l) => s + l[2], 0);
  if (d !== c) return { error: `Записът не балансира: дебит ${money(d)} ≠ кредит ${money(c)}.` };
  const pg = await db();
  const touchesVat = lines.some((l) => l[0].startsWith("453"));
  let err = "", newId = id;
  await pg.transaction(async (t) => {
    if (id) {
      const old = (await t.query<{ date: string; doc_type: string }>("select date::text, doc_type from journal where id=$1", [id])).rows[0];
      if (!old || old.doc_type !== "manual") { err = "Само ръчните записи се редактират тук. Останалите се променят от своя документ."; return; }
      const oldVat = (await t.query("select 1 from journal_lines where entry_id=$1 and account like '453%'", [id])).rows.length > 0;
      if (oldVat && await vatLocked(t, old.date)) { err = `Записът засяга ДДС в приключен месец. ${openVatMonth(old.date).replace(/^п/, "П")}.`; return; }
    }
    err = await lockErr(t, date, id ? (await t.query<{ date: string }>("select date::text from journal where id=$1", [id])).rows[0]?.date : null);
    if (err) return;
    if (touchesVat && await vatLocked(t, date)) { err = `Месецът е приключен по ДДС, а записът засяга сметки 453. ${openVatMonth(date).replace(/^п/, "П")}.`; return; }
    if (id) { await assertNotReversed(t, [id]); await t.query("delete from journal where id=$1", [id]); await audit(t, "unpost", "manual", id); }
    await post(t, date, "manual", null, description, lines);
    newId = (await t.query<{ id: number }>("select max(id) id from journal where doc_type='manual'")).rows[0].id;
    await t.query("update journal set doc_id=id, doc_no=$2, party_id=$3 where id=$1", [newId, docNo || null, partyId]);
    await setEntryCostCenter(t, newId, fd);
    if (id) await moveAttachments(t, "entry", id, newId);
    if (fd.get("save_template") === "on") {
      const name = str(fd.get("template_name")) || description;
      await t.query("insert into journal_templates (name, description, lines) values ($1,$2,$3)",
        [name, description, JSON.stringify(lines.map(([account, debit, credit]) => ({ account, debit, credit })))]);
    }
  });
  if (err) return { error: err };
  revalidatePath("/", "layout");
  redirect(`/ledger/entry/${newId}?saved=1`);
}

export async function deleteManual(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const e = (await pg.query<{ date: string; doc_type: string }>("select date::text, doc_type from journal where id=$1", [id])).rows[0];
  if (!e || e.doc_type !== "manual") redirect("/ledger?tab=journal");
  const vat = (await pg.query("select 1 from journal_lines where entry_id=$1 and account like '453%'", [id])).rows.length > 0;
  if (vat && await vatLocked(pg, e.date)) redirect(`/ledger/entry/${id}?err=${encodeURIComponent(`Записът засяга ДДС в приключен месец. ${openVatMonth(e.date).replace(/^п/, "П")}.`)}`);
  const le = await lockErr(pg, e.date);
  if (le) redirect(`/ledger/entry/${id}?err=${encodeURIComponent(le)}`);
  const rev = (await pg.query<{ id: number }>("select id from journal where reverses_id=$1", [id])).rows[0];
  if (rev) redirect(`/ledger/entry/${id}?err=${encodeURIComponent(`Записът е сторниран със запис № ${rev.id}. Изтрийте първо сторното.`)}`);
  await pg.query("delete from journal where id=$1", [id]);
  await audit(pg, "delete", "manual", id, { date: e.date });
  revalidatePath("/", "layout");
  redirect("/ledger?tab=journal&deleted=1");
}

export async function deleteTemplate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await pg.query("delete from journal_templates where id=$1", [Number(fd.get("id"))]);
  revalidatePath("/ledger/new");
  redirect("/ledger/new");
}

/** Начални салда: заменя всички записи тип 'opening' с един балансиран запис. */
export async function saveOpening(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("accountant");
  const date = str(fd.get("date"));
  if (!date) return { error: "Въведете дата на началните салда." };
  const { lines, error } = await parseLines(fd);
  if (error) return { error };
  const d = lines.reduce((s, l) => s + l[1], 0), c = lines.reduce((s, l) => s + l[2], 0);
  if (d !== c) return { error: `Салдата не балансират: дебитни ${money(d)} ≠ кредитни ${money(c)}. Разликата обикновено е в печалбата от минали години (сметка 122 или 121).` };
  const pg = await db();
  const later = (await pg.query<{ d: string | null }>("select min(date)::text d from journal where doc_type<>'opening'")).rows[0].d;
  if (later && later < date) return { error: `Има записи преди тази дата (от ${later.split("-").reverse().join(".")}). Началните салда трябва да са към дата преди първия запис.` };
  const prevOpening = (await pg.query<{ d: string | null }>("select min(date)::text d from journal where doc_type='opening'")).rows[0].d;
  const le = await lockErr(pg, date, prevOpening);
  if (le) return { error: le };
  await pg.transaction(async (t) => {
    await assertNotReversed(t, (await t.query<{ id: number }>("select id from journal where doc_type='opening'")).rows.map((r) => r.id));
    await t.query("delete from journal where doc_type='opening'");
    if (lines.length) await post(t, date, "opening", null, "Начални салда", lines);
  });
  revalidatePath("/", "layout");
  redirect("/ledger/opening?saved=1");
}
