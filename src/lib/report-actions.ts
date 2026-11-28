"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { db } from "./db";
import { ensureCostCenters } from "./costcenters";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

export async function saveCostCenter(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id")) || 0, code = str(fd.get("code")), name = str(fd.get("name")), active = fd.get("active") !== "off";
  const url = "/reports/cost-centers";
  if (!code || !name) back(url, "Попълнете код и име на обекта.");
  const pg = await db();
  await ensureCostCenters(pg);
  if ((await pg.query("select 1 from cost_centers where lower(code)=lower($1) and id<>$2", [code, id])).rows.length) back(url, `Вече има обект с код ${code}.`);
  if (id) await pg.query("update cost_centers set code=$2, name=$3, active=$4 where id=$1", [id, code, name, active]);
  else await pg.query("insert into cost_centers (code, name) values ($1,$2)", [code, name]);
  done(`${url}?saved=1`);
}

export async function deleteCostCenter(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureCostCenters(pg);
  const used = (await pg.query("select 1 from invoices where cost_center_id=$1 union all select 1 from journal where cost_center_id=$1 union all select 1 from journal_lines where cost_center_id=$1 limit 1", [id])).rows.length;
  if (used) back("/reports/cost-centers", "Обектът се използва във фактури или записи. Може да го направите неактивен.");
  await pg.query("delete from cost_centers where id=$1", [id]);
  done("/reports/cost-centers");
}

/** Записва бюджета за годината: полета b_<сметка>_<месец> в евро. Празно поле изтрива стойността. */
export async function saveBudget(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const pg = await db();
  await ensureCostCenters(pg);
  const known = new Set((await pg.query<{ code: string }>("select code from accounts where code like '6%' or code like '7%'")).rows.map((r) => r.code));
  await pg.transaction(async (t) => {
    for (const [k, v] of fd.entries()) {
      const m = /^b_(\w+)_(\d{1,2})$/.exec(k);
      if (!m || !known.has(m[1])) continue;
      const month = Number(m[2]);
      if (month < 1 || month > 12) continue;
      const a = cents(v);
      if (!str(v) || !a) await t.query("delete from budgets where year=$1 and month=$2 and account=$3", [y, month, m[1]]);
      else await t.query("insert into budgets (year, month, account, amount) values ($1,$2,$3,$4) on conflict (year, month, account) do update set amount=excluded.amount", [y, month, m[1], a]);
    }
  });
  done(`/reports/budget?y=${y}&saved=1`);
}

/** Попълва бюджета от фактическите суми за предходната година, с процент промяна. */
export async function budgetFromLastYear(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), pct = Number(str(fd.get("pct")).replace(",", ".")) || 0;
  const pg = await db();
  await ensureCostCenters(pg);
  const { rows } = await pg.query<{ account: string; m: number; s: number }>(`
    select l.account, extract(month from j.date)::int m, sum(case when l.account like '7%' then l.credit-l.debit else l.debit-l.credit end)::int s
    from journal j join journal_lines l on l.entry_id=j.id where j.date between $1 and $2 and j.doc_type<>'yearclose' and (l.account like '6%' or l.account like '7%') group by 1,2`, [`${y - 1}-01-01`, `${y - 1}-12-31`]);
  if (!rows.length) back(`/reports/budget?y=${y}`, `Няма данни за ${y - 1}.`);
  await pg.transaction(async (t) => {
    for (const r of rows) if (r.s) await t.query("insert into budgets (year, month, account, amount) values ($1,$2,$3,$4) on conflict (year, month, account) do update set amount=excluded.amount", [y, r.m, r.account, Math.round(r.s * (1 + pct / 100))]);
  });
  done(`/reports/budget?y=${y}&saved=1`);
}

export async function addArt73(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), egn = str(fd.get("egn")), name = str(fd.get("name")), kind = str(fd.get("kind")) || "rent";
  const gross = cents(fd.get("gross")), tax = cents(fd.get("tax"));
  const url = `/reports/art73?y=${y}`;
  if (!/^\d{10}$/.test(egn) || !name || gross <= 0) back(url, "Попълнете ЕГН (10 цифри), име и сума.");
  if (!["civil", "rent", "dividend", "other"].includes(kind)) back(url, "Невалиден вид доход.");
  const costs = kind === "rent" ? Math.round(gross * 0.1) : 0; // 10% нормативно признати разходи при наем (чл. 31)
  const pg = await db();
  await ensureCostCenters(pg);
  await pg.query("insert into art73_manual (year, egn, name, kind, gross, costs, tax) values ($1,$2,$3,$4,$5,$6,$7)", [y, egn, name, kind, gross, costs, tax]);
  done(`${url}&saved=1`);
}

export async function deleteArt73(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id")), y = Number(fd.get("year"));
  const pg = await db();
  await ensureCostCenters(pg);
  await pg.query("delete from art73_manual where id=$1", [id]);
  done(`/reports/art73?y=${y}`);
}
