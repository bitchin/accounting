"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db } from "./db";
import { ensureChart, subCodeError } from "./chart";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (err: string): never => redirect(`/ledger/accounts?err=${encodeURIComponent(err)}`);
const done = (q: string): never => { revalidatePath("/ledger", "layout"); redirect(`/ledger/accounts?${q}`); };

export async function addSubAccount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureChart(pg);
  const parent = str(fd.get("parent")), code = str(fd.get("code")).replace(/\s/g, ""), name = str(fd.get("name"));
  const p = (await pg.query<{ type: string; name: string }>("select type, name from accounts where code=$1", [parent])).rows[0];
  if (!p) back("Изберете основна сметка.");
  if (/^50[34]/.test(parent)) back("Банковите сметки се добавят от „Банкови сметки“, за да работят преводите и извлеченията.");
  const e = subCodeError(parent, code);
  if (e) back(e);
  if (!name) back("Въведете име на подсметката, напр. „Наем офис“ или името на клиента.");
  if ((await pg.query("select 1 from accounts where code=$1", [code])).rows.length) back(`Сметка ${code} вече съществува.`);
  await pg.query("insert into accounts (code, name, type, parent, custom) values ($1,$2,$3,$4,true)", [code, name.slice(0, 120), p.type, parent]);
  await audit(pg, "create", "account", code, { parent, name });
  done(`saved=${encodeURIComponent(code)}#a${encodeURIComponent(parent)}`);
}

export async function renameAccount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureChart(pg);
  const code = str(fd.get("code")), name = str(fd.get("name"));
  if (!name) back("Името не може да е празно.");
  const a = (await pg.query<{ custom: boolean }>("select custom from accounts where code=$1", [code])).rows[0];
  if (!a) back("Няма такава сметка.");
  if (!a.custom) back("Имената на сметките от Националния сметкоплан не се променят. Добавете подсметка със свое име.");
  await pg.query("update accounts set name=$2 where code=$1", [code, name.slice(0, 120)]);
  await audit(pg, "rename", "account", code, { name });
  done("renamed=1");
}

export async function toggleAccount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureChart(pg);
  const code = str(fd.get("code"));
  const a = (await pg.query<{ custom: boolean; active: boolean }>("select custom, active from accounts where code=$1", [code])).rows[0];
  if (!a?.custom) back("Само собствените подсметки може да се скриват.");
  if (a.active) {
    const bal = Number((await pg.query<{ s: number }>("select coalesce(sum(debit-credit),0)::int s from journal_lines where account=$1", [code])).rows[0].s);
    if (bal) back(`Сметка ${code} има салдо. Първо я нулирайте с ръчен запис, после я скрийте.`);
  }
  await pg.query("update accounts set active = not active where code=$1", [code]);
  await audit(pg, a.active ? "deactivate" : "activate", "account", code);
  done("toggled=1");
}

export async function deleteAccount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureChart(pg);
  const code = str(fd.get("code"));
  const a = (await pg.query<{ custom: boolean }>("select custom from accounts where code=$1", [code])).rows[0];
  if (!a?.custom) back("Сметките от Националния сметкоплан не се изтриват.");
  const used = (await pg.query("select 1 from journal_lines where account=$1 limit 1", [code])).rows.length > 0;
  if (used) back(`Сметка ${code} има записи и не може да се изтрие. Можете да я скриете, когато салдото е нула.`);
  const tpl = (await pg.query<{ name: string }>("select name from journal_templates where lines::text like $1 limit 1", [`%"${code}"%`])).rows[0];
  if (tpl) back(`Сметка ${code} се използва в шаблона „${tpl.name}“.`);
  if ((await pg.query("select 1 from accounts where parent=$1 limit 1", [code])).rows.length) back(`Сметка ${code} има подсметки. Първо изтрийте тях.`);
  await pg.query("delete from accounts where code=$1", [code]);
  await audit(pg, "delete", "account", code);
  done("deleted=1");
}
