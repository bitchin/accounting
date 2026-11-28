"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { db, post, unpost, vatLocked } from "./db";
import { annualCoef, partialVat } from "./vat-extra";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round((parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) || 0) * 100);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function saveVatSettings(fd: FormData) {
  await requireRole("accountant");
  const cash = fd.get("vat_cash") === "on";
  const partial = fd.get("partial") === "on";
  const coef = parseFloat(str(fd.get("vat_coef")).replace(",", "."));
  if (partial && !(coef > 0 && coef <= 1)) back("/vat/settings", "Коефициентът трябва да е между 0,01 и 1,00.");
  const pg = await db();
  await pg.query("update settings set vat_cash=$1, vat_coef=$2 where id=1", [cash, partial ? coef : null]);
  done("/vat/settings?saved=1");
}

/** Годишна корекция по чл. 73, ал. 8: влиза в декларацията за декември (клетка 43), годишният коефициент става коефициент за следващата година. */
export async function applyAnnualCorrection(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const url = `/vat/settings?y=${y}`;
  const pg = await db();
  if (await vatLocked(pg, `${y}-12-01`)) back(url, "ДДС за декември е приключен. Първо го отворете отново, за да влезе корекцията в декларацията.");
  const st = (await pg.query<{ vat_coef: string | null }>("select vat_coef::text from settings where id=1")).rows[0];
  const applied = st?.vat_coef != null ? Number(st.vat_coef) : 1;
  const a = await annualCoef(pg, y);
  const vat = (await partialVat(pg, y)).reduce((s, r) => s + r.vat, 0);
  const correction = Math.round(vat * a.coef) - Math.round(vat * applied);
  await pg.query("insert into vat_coef_year (year, coef, correction, applied_month) values ($1,$2,$3,12) on conflict (year) do update set coef=excluded.coef, correction=excluded.correction, applied_month=12", [y, a.coef, correction]);
  if (fd.get("next") === "on") await pg.query("update settings set vat_coef=$1 where id=1", [a.coef]);
  done(`${url}&applied=1`);
}

export async function removeAnnualCorrection(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const pg = await db();
  if (await vatLocked(pg, `${y}-12-01`)) back(`/vat/settings?y=${y}`, "ДДС за декември е приключен.");
  await pg.query("delete from vat_coef_year where year=$1", [y]);
  done(`/vat/settings?y=${y}`);
}

const CUSTOMS = "Агенция „Митници“";

/** Внос от страна извън ЕС: ДДС по митническата декларация (вид документ 07). Дт 4531 / Кт 401 (към митницата). */
export async function saveImport(fd: FormData) {
  await requireRole("accountant");
  const date = str(fd.get("date")), number = str(fd.get("number")), desc = str(fd.get("description")) || "Внос на стоки";
  const base = cents(fd.get("base")), vat = cents(fd.get("vat"));
  const url = "/vat/import";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !number || base <= 0 || vat <= 0) back(url, "Попълнете дата, номер на митническата декларация, данъчна основа и ДДС.");
  if (vat > base * 0.21) back(url, "ДДС е повече от 20% от основата. Проверете сумите от митническата декларация.");
  const pg = await db();
  if (await vatLocked(pg, date)) back(url, "Месецът е приключен по ДДС.");
  try {
    await pg.transaction(async (t) => {
      let party = (await t.query<{ id: number }>("select id from parties where name=$1", [CUSTOMS])).rows[0]?.id;
      if (!party) party = (await t.query<{ id: number }>("insert into parties (name, country) values ($1,'BG') returning id", [CUSTOMS])).rows[0].id;
      if ((await t.query("select 1 from invoices where doc_type='customs' and number=$1", [number])).rows.length) throw new Error(`Вече има митническа декларация № ${number}.`);
      const rate = Math.abs(vat - base * 0.09) < Math.abs(vat - base * 0.2) ? 9 : 20;
      const id = (await t.query<{ id: number }>(`insert into invoices (kind, number, party_id, date, due, description, category, net, vat, vat_rate, doc_type)
        values ('in',$1,$2,$3,$3,$4,'other',0,$5,$6,'customs') returning id`, [number, party, date, desc, vat, rate])).rows[0].id;
      await t.query("insert into invoice_lines (invoice_id, pos, description, unit, qty, price, vat_rate, category, net, vat) values ($1,1,$2,'бр.',1,$3,$4,'other',$3,$5)", [id, desc, base, rate, vat]);
      await post(t, date, "invoice", id, `ДДС при внос, МД ${number}`, [["4531", vat, 0], ["401", 0, vat]]);
    });
  } catch (e) { back(url, msg(e)); }
  done(`${url}?saved=1`);
}

export async function deleteImport(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  const r = (await pg.query<{ date: string; paid: number }>("select date::text, (select count(*) from payments where invoice_id=$1)::int paid from invoices where id=$1 and doc_type='customs'", [id])).rows[0];
  if (!r) back("/vat/import", "Няма такъв документ.");
  if (await vatLocked(pg, r.date)) back("/vat/import", "Месецът е приключен по ДДС.");
  if (r.paid) back("/vat/import", "Първо изтрийте плащането към митницата.");
  try { await pg.transaction(async (t) => { await unpost(t, "invoice", id); await t.query("delete from invoices where id=$1", [id]); }); }
  catch (e) { back("/vat/import", msg(e)); }
  done("/vat/import");
}
