"use server";
import { money } from "./format.ts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { db, post, unpost } from "./db";
import { DIV_KINDS, EXP_TAX_KINDS, EXP_TAX_RATE, ensureTaxes, type DivKind } from "./taxes";
import { checkEgn } from "./validate";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

export async function addExpenseTax(fd: FormData) {
  await requireRole("accountant");
  const date = str(fd.get("date")), kind = str(fd.get("kind")), base = cents(fd.get("base")), desc = str(fd.get("description"));
  const url = `/taxes?y=${date.slice(0, 4)}`;
  if (!(kind in EXP_TAX_KINDS) || base <= 0 || !date) back(url, "Попълнете дата, вид и сума на разхода.");
  const tax = Math.round((base * EXP_TAX_RATE) / 100);
  const pg = await db();
  await ensureTaxes(pg);
  try {
    await pg.transaction(async (t) => {
      const id = (await t.query<{ id: number }>("insert into expense_tax (date, kind, base, description) values ($1,$2,$3,$4) returning id", [date, kind, base, desc || EXP_TAX_KINDS[kind as keyof typeof EXP_TAX_KINDS]])).rows[0].id;
      await post(t, date, "exptax", id, `Данък върху разходите: ${desc || EXP_TAX_KINDS[kind as keyof typeof EXP_TAX_KINDS]}`, [["606", tax, 0], ["4543", 0, tax]]);
    });
  } catch (e) { back(url, e instanceof Error ? e.message : String(e)); }
  done(`${url}&saved=1`);
}

export async function deleteExpenseTax(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id")), y = str(fd.get("year"));
  const pg = await db();
  try {
    await pg.transaction(async (t) => { await unpost(t, "exptax", id); await t.query("delete from expense_tax where id=$1", [id]); });
  } catch (e) { back(`/taxes?y=${y}`, e instanceof Error ? e.message : String(e)); }
  done(`/taxes?y=${y}`);
}

export async function saveAdvance(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), expected = cents(fd.get("expected")), mode = str(fd.get("mode"));
  if (!["none", "quarterly", "monthly"].includes(mode) || expected < 0) back(`/taxes?y=${y}`, "Невалидни данни.");
  const pg = await db();
  await ensureTaxes(pg);
  await pg.query("insert into zkpo_advance (year, expected, mode) values ($1,$2,$3) on conflict (year) do update set expected=excluded.expected, mode=excluded.mode", [y, expected, mode]);
  done(`/taxes?y=${y}&saved=1`);
}

/** Решение за разпределяне на дивидент: Дт 122 / Кт 493 (нето) и Кт 4545 (удържан данък). */
export async function addDividend(fd: FormData) {
  await requireRole("accountant");
  const date = str(fd.get("date")), name = str(fd.get("name")), egn = str(fd.get("egn")), kind = str(fd.get("kind")) as DivKind, gross = cents(fd.get("gross"));
  const url = `/taxes?y=${date.slice(0, 4)}`;
  if (!date || !name || gross <= 0 || !(kind in DIV_KINDS)) back(url, "Попълнете дата, получател и сума.");
  if ((kind === "person") && egn) { const e = checkEgn(egn); if (e) back(url, e); }
  const pg = await db();
  await ensureTaxes(pg);
  const retained = -Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='122' and j.date <= $1", [date])).rows[0].s);
  if (gross > retained) back(url, `Неразпределената печалба (сметка 122) е само ${money(retained)}. Първо приключете годината и разпределете резултата.`);
  const tax = Math.round((gross * DIV_KINDS[kind].rate) / 100);
  try {
    await pg.transaction(async (t) => {
      const id = (await t.query<{ id: number }>("insert into dividends (date, name, egn, kind, gross, tax) values ($1,$2,$3,$4,$5,$6) returning id", [date, name, egn || null, kind, gross, tax])).rows[0].id;
      await post(t, date, "dividend", id, `Дивидент за ${name}`, [["122", gross, 0], ["493", 0, gross - tax], ["4545", 0, tax]]);
    });
  } catch (e) { back(url, e instanceof Error ? e.message : String(e)); }
  done(`${url}&saved=1`);
}

export async function deleteDividend(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id")), y = str(fd.get("year"));
  const pg = await db();
  try {
    await pg.transaction(async (t) => { await unpost(t, "dividend", id); await t.query("delete from dividends where id=$1", [id]); });
  } catch (e) { back(`/taxes?y=${y}`, e instanceof Error ? e.message : String(e)); }
  done(`/taxes?y=${y}`);
}

/** Разпределя резултата за приключена година: печалба Дт 123 / Кт 122 (и законови резерви 111), загуба Дт 121 / Кт 123. */
export async function allocateResult(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), py = y - 1, reservePct = Math.max(0, Math.min(100, Number(fd.get("reserve_pct")) || 0)), date = str(fd.get("date")) || `${y}-06-30`;
  const pg = await db();
  if (!(await pg.query("select 1 from journal where doc_type='yearclose' and doc_id=$1", [py])).rows.length) back(`/taxes?y=${y}`, `Първо приключете ${py} година.`);
  const r123 = -Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='123' and j.date <= $1", [`${py}-12-31`])).rows[0].s);
  if (!r123) back(`/taxes?y=${y}`, "Няма резултат за разпределяне.");
  const lines: [string, number, number][] = r123 > 0
    ? (() => { const res = Math.round((r123 * reservePct) / 100); return [["123", r123, 0], ["111", 0, res], ["122", 0, r123 - res]] as [string, number, number][]; })()
    : [["121", -r123, 0], ["123", 0, -r123]];
  try { await pg.transaction((t) => post(t, date, "allocate", py, `Разпределение на резултата за ${py}`, lines)); }
  catch (e) { back(`/taxes?y=${y}`, e instanceof Error ? e.message : String(e)); }
  done(`/taxes?y=${y}&saved=1`);
}

export async function undoAllocate(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const pg = await db();
  try { await pg.transaction((t) => unpost(t, "allocate", y - 1)); } catch (e) { back(`/taxes?y=${y}`, e instanceof Error ? e.message : String(e)); }
  done(`/taxes?y=${y}`);
}
