import "server-only";
import { db } from "./db";
import { yearEnd } from "./yearend";
import { cashFlow, equityStatement } from "./fin-reports";

// Прагове по ЗСч (в евро), 2 от 3 критерия за две поредни години. Показват се като ориентир – счетоводителят потвърждава категорията.
export const SIZE = [
  { key: "micro", label: "Микропредприятие", assets: 350000_00, revenue: 700000_00, staff: 10 },
  { key: "small", label: "Малко предприятие", assets: 4000000_00, revenue: 8000000_00, staff: 50 },
  { key: "medium", label: "Средно предприятие", assets: 20000000_00, revenue: 40000000_00, staff: 250 },
] as const;
export function sizeCategory(assets: number, revenue: number, staff: number) {
  for (const s of SIZE) if ([assets <= s.assets, revenue <= s.revenue, staff <= s.staff].filter(Boolean).length >= 2) return s;
  return { key: "large", label: "Голямо предприятие" } as const;
}

/** Движение на дълготрайните активи за годината (по сметки на групите): стойност и амортизация. */
export async function assetMovement(y: number) {
  const pg = await db();
  const s = `${y}-01-01`, e = `${y}-12-31`;
  const { rows } = await pg.query<{ category: string; open: number; added: number; disposed: number; dep_open: number; dep_year: number; dep_off: number }>(`
    select a.category,
      coalesce(sum(case when a.acquired_on < $1 and (a.disposed_on is null or a.disposed_on >= $1) then a.cost end),0)::int open,
      coalesce(sum(case when a.acquired_on between $1 and $2 then a.cost end),0)::int added,
      coalesce(sum(case when a.disposed_on between $1 and $2 then a.cost end),0)::int disposed,
      coalesce(sum((select sum(d.amount) from depr_lines d where d.asset_id=a.id and d.year < $3) ),0)::int dep_open,
      coalesce(sum((select sum(d.amount) from depr_lines d where d.asset_id=a.id and d.year = $3) ),0)::int dep_year,
      coalesce(sum(case when a.disposed_on between $1 and $2 then (select sum(d.amount) from depr_lines d where d.asset_id=a.id and d.year <= $3) end),0)::int dep_off
    from assets a where a.acquired_on <= $2 group by a.category order by a.category`, [s, e, y]);
  return rows.map((r) => ({ category: r.category, open: Number(r.open), added: Number(r.added), disposed: Number(r.disposed), close: Number(r.open) + Number(r.added) - Number(r.disposed),
    depOpen: Number(r.dep_open), depYear: Number(r.dep_year), depOff: Number(r.dep_off), depClose: Number(r.dep_open) + Number(r.dep_year) - Number(r.dep_off) }));
}

export async function gfo(y: number) {
  const pg = await db();
  const [cur, prev, cf, cfPrev, eq, assets] = await Promise.all([
    yearEnd(y), yearEnd(y - 1), cashFlow(`${y}-01-01`, `${y}-12-31`), cashFlow(`${y - 1}-01-01`, `${y - 1}-12-31`), equityStatement(y), assetMovement(y)]);
  const staff = Number((await pg.query<{ n: number }>("select count(*)::int n from employees where start_date <= $1", [`${y}-12-31`])).rows[0].n);
  const size = sizeCategory(cur.balance.assets, cur.totalIncome, staff);
  const hasPrev = prev.totalIncome !== 0 || prev.totalExp !== 0 || prev.balance.assets !== 0;
  return { y, cur, prev, hasPrev, cf, cfPrev, eq, assets, staff, size };
}
