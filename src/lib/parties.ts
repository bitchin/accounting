import "server-only";
// Един контрагент веднъж: търсене преди създаване и сливане на повтарящите се.
import type { PGlite } from "@electric-sql/pglite";
import { dupGroups, eikOf, partyKey, type PRow } from "./party-core";

type Q = Pick<PGlite, "query">;

/** Вече въведен контрагент: по ЕИК/ДДС номер, после по името (кирилица или латиница, без правната форма). */
export async function findParty(t: Q, v: { name?: string | null; eik?: string | null; vat?: string | null }): Promise<{ id: number; name: string; eik: string | null } | null> {
  const eik = eikOf(v.eik, v.vat);
  const vat = String(v.vat ?? "").toUpperCase().replace(/\s/g, "");
  if (eik || vat) {
    const r = (await t.query<{ id: number; name: string; eik: string | null }>(
      "select id, name, eik from parties where ($1<>'' and (regexp_replace(coalesce(eik,''),'\\D','','g')=$1 or upper(coalesce(vat_no,''))='BG'||$1)) or ($2<>'' and upper(replace(coalesce(vat_no,''),' ',''))=$2) order by id limit 1", [eik, vat])).rows[0];
    if (r) return r;
  }
  const key = partyKey(String(v.name ?? ""));
  if (key.length < 3) return null;
  const all = (await t.query<{ id: number; name: string; eik: string | null; vat_no: string | null }>("select id, name, eik, vat_no from parties order by id")).rows;
  // същото име, но друг ЕИК: друга фирма
  return all.find((p) => partyKey(p.name) === key && (!eik || !eikOf(p.eik, p.vat_no) || eikOf(p.eik, p.vat_no) === eik)) ?? null;
}

/** Намира контрагента или го създава; допълва ЕИК/ДДС номер, ако досега ги е нямал. */
export async function findOrCreateParty(t: Q, v: { name: string; eik?: string | null; vat?: string | null; country?: string; email?: string | null; address?: string | null }): Promise<number> {
  const f = await findParty(t, v);
  const eik = String(v.eik ?? "").trim() || null, vat = String(v.vat ?? "").trim() || null;
  if (f) {
    await t.query("update parties set eik=coalesce(nullif(eik,''),$2), vat_no=coalesce(nullif(vat_no,''),$3), email=coalesce(nullif(email,''),$4), address=coalesce(nullif(address,''),$5) where id=$1", [f.id, eik, vat, v.email || null, v.address || null]);
    return f.id;
  }
  return (await t.query<{ id: number }>("insert into parties (name, eik, vat_no, country, email, address) values ($1,$2,$3,$4,$5,$6) returning id",
    [v.name.trim(), eik, vat, v.country || "BG", v.email || null, v.address || null])).rows[0].id;
}

/** Слива контрагентите drop в keep: всички документи минават към keep, празните полета му се допълват, после drop се изтриват. */
export async function mergeParties(t: Q, keep: number, drop: number[]) {
  const ids = drop.filter((d) => d !== keep);
  if (!ids.length) return;
  const cols = (await t.query<{ table_name: string }>("select table_name from information_schema.columns where table_schema=current_schema() and column_name='party_id' and table_name<>'parties'")).rows;
  for (const c of cols) await t.query(`update "${c.table_name}" set party_id=$1 where party_id = any($2::int[])`, [keep, ids]);
  // недовършените сканирани документи помнят контрагента в JSON
  if ((await t.query("select 1 from information_schema.tables where table_schema=current_schema() and table_name='scan_drafts'")).rows.length)
    for (const d of ids) await t.query("update scan_drafts set data=jsonb_set(data, '{scan,prefill,partyId}', to_jsonb($1::text)) where data->'scan'->'prefill'->>'partyId'=$2", [String(keep), String(d)]);
  const pc = (await t.query<{ column_name: string }>("select column_name from information_schema.columns where table_schema=current_schema() and table_name='parties' and column_name not in ('id','name')")).rows.map((r) => r.column_name);
  for (const col of pc)
    await t.query(`update parties set "${col}"=(select p2."${col}" from parties p2 where p2.id = any($2::int[]) and p2."${col}" is not null and p2."${col}"::text<>'' order by p2.id limit 1)
      where id=$1 and ("${col}" is null or "${col}"::text='')`, [keep, ids]);
  await t.query("delete from parties where id = any($1::int[])", [ids]);
}

/** Всички групи повтарящи се контрагенти (първият остава). */
export async function partyDuplicates(t: Q): Promise<PRow[][]> {
  const rows = (await t.query<PRow>(`select p.id, p.name, p.eik, p.vat_no, (select count(*) from invoices i where i.party_id=p.id)::int uses from parties p order by p.id`)).rows;
  return dupGroups(rows);
}

/** Слива всички повтарящи се. Връща колко записа са премахнати. */
export async function dedupeParties(t: Q): Promise<number> {
  let n = 0;
  await t.query("create table if not exists party_merges (id serial primary key, at timestamptz default now(), keep_id int, keep_name text, dropped text[])");
  for (const g of await partyDuplicates(t)) {
    await mergeParties(t, g[0].id, g.slice(1).map((r) => r.id)); n += g.length - 1;
    await t.query("insert into party_merges (keep_id, keep_name, dropped) values ($1,$2,$3)", [g[0].id, g[0].name, g.slice(1).map((r) => r.name)]);
  }
  return n;
}

/** Обединените през последните 14 дни (за да се вижда какво е станало). */
export async function recentMerges(t: Q): Promise<{ keep_id: number; keep_name: string; dropped: string[] }[]> {
  if (!(await t.query("select 1 from information_schema.tables where table_schema=current_schema() and table_name='party_merges'")).rows.length) return [];
  return (await t.query<{ keep_id: number; keep_name: string; dropped: string[] }>("select keep_id, keep_name, dropped from party_merges where at > now() - interval '14 days' order by id")).rows;
}

/** Еднократно при стартиране. */
export async function dedupePartiesOnce(pg: Q) {
  await pg.query("create table if not exists app_flags (key text primary key)");
  if ((await pg.query("select 1 from app_flags where key='parties_dedup_v1'")).rows.length) return;
  await dedupeParties(pg);
  await pg.query("insert into app_flags (key) values ('parties_dedup_v1') on conflict do nothing");
}
