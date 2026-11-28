// Обекти / проекти (центрове на разходи): отчитане на приходи и разходи по обект
import type { PGlite, Transaction } from "@electric-sql/pglite";

type Q = PGlite | Transaction;

export const CC_DDL = `
create table if not exists cost_centers (id serial primary key, code text not null, name text not null, active boolean not null default true);
alter table journal add column if not exists cost_center_id int;
alter table journal_lines add column if not exists cost_center_id int;
alter table invoices add column if not exists cost_center_id int;
create table if not exists budgets (year int not null, month int not null, account text not null, amount int not null, primary key (year, month, account));
create table if not exists art73_manual (id serial primary key, year int not null, egn text not null, name text not null, kind text not null, gross int not null, costs int not null default 0, tax int not null default 0, note text);
`;
const ready = new WeakSet<object>();
export async function ensureCostCenters(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(CC_DDL);
  ready.add(pg);
}

export type CostCenter = { id: number; code: string; name: string; active: boolean };
export async function listCostCenters(pg: Q, activeOnly = false): Promise<CostCenter[]> {
  await ensureCostCenters(pg);
  return (await pg.query<CostCenter>(`select id, code, name, active from cost_centers ${activeOnly ? "where active" : ""} order by code`)).rows;
}

/** Обектът от формата (поле cost_center_id) към фактура. */
export async function setInvoiceCostCenter(t: Q, invoiceId: number, fd: FormData) {
  if (!fd.has("cost_center_id")) return;
  await ensureCostCenters(t);
  await t.query("update invoices set cost_center_id=$2 where id=$1", [invoiceId, Number(fd.get("cost_center_id")) || null]);
}
/** Обектът от формата към ръчен счетоводен запис. */
export async function setEntryCostCenter(t: Q, entryId: number, fd: FormData) {
  if (!fd.has("cost_center_id")) return;
  await ensureCostCenters(t);
  await t.query("update journal set cost_center_id=$2 where id=$1", [entryId, Number(fd.get("cost_center_id")) || null]);
}

/** Обект на всеки ред: собственият на реда, на записа или на фактурата, от която е записът. */
export const CC_EXPR = "coalesce(l.cost_center_id, j.cost_center_id, (select i.cost_center_id from invoices i where j.doc_type='invoice' and i.id=j.doc_id))";

/** Приходи, разходи и резултат по обект за период. */
export async function profitByCostCenter(pg: Q, from: string, to: string) {
  await ensureCostCenters(pg);
  const { rows } = await pg.query<{ cc: number | null; account: string; name: string; s: number }>(`
    select ${CC_EXPR} cc, l.account, a.name, sum(l.debit - l.credit)::int s
    from journal j join journal_lines l on l.entry_id=j.id join accounts a on a.code=l.account
    where j.date between $1 and $2 and j.doc_type<>'yearclose' and (l.account like '6%' or l.account like '7%')
    group by 1,2,3 order by 2`, [from, to]);
  const ccs = await listCostCenters(pg);
  const groups = [...ccs.map((c) => ({ id: c.id as number | null, label: `${c.code} · ${c.name}` })), { id: null, label: "Без обект" }];
  return groups.map((g) => {
    const mine = rows.filter((r) => r.cc === g.id);
    const income = -mine.filter((r) => r.account.startsWith("7")).reduce((s, r) => s + r.s, 0);
    const expense = mine.filter((r) => r.account.startsWith("6")).reduce((s, r) => s + r.s, 0);
    return { ...g, income, expense, profit: income - expense, accounts: mine.map((r) => ({ account: r.account, name: r.name, amount: r.account.startsWith("7") ? -r.s : r.s })) };
  }).filter((g) => g.id !== null || g.accounts.length > 0);
}
