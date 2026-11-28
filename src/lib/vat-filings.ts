import type { PGlite } from "@electric-sql/pglite";

type Q = Pick<PGlite, "query">;

export type VatFiling = {
  id: number; year: number; month: number; version: number; closed_at: string; reopened_at: string | null; reopen_reason: string | null;
  totals: { decl: Record<string, number>; sales: number; purchases: number } | null; prev_lock: string | null; locked_to: string | null;
};

/** История на приключванията (подадените декларации) за месеца, най-старата първо. */
export async function vatFilings(pg: Q, year: number, month: number): Promise<VatFiling[]> {
  return (await pg.query<VatFiling>(`select id, year, month, version, closed_at::text, reopened_at::text, reopen_reason, totals,
      to_char(prev_lock, 'YYYY-MM-DD') prev_lock, to_char(locked_to, 'YYYY-MM-DD') locked_to
    from vat_filings where year=$1 and month=$2 order by version, id`, [year, month])).rows;
}

/** Записва нова версия при приключване на месеца. Заключването на периода е по желание. */
export async function recordFiling(t: Q, year: number, month: number, totals: VatFiling["totals"], lock: boolean) {
  const v = (await t.query<{ n: number }>("select coalesce(max(version),0)::int n from vat_filings where year=$1 and month=$2", [year, month])).rows[0].n + 1;
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  let prev: string | null = null, to: string | null = null;
  if (lock) {
    prev = (await t.query<{ d: string | null }>("select to_char(locked_until, 'YYYY-MM-DD') d from settings where id=1")).rows[0]?.d ?? null;
    if (!prev || prev < last) { to = last; await t.query("update settings set locked_until=$1 where id=1", [last]); }
  }
  await t.query("insert into vat_filings (year, month, version, totals, prev_lock, locked_to) values ($1,$2,$3,$4,$5,$6)",
    [year, month, v, totals ? JSON.stringify(totals) : null, to ? prev : null, to]);
  return { version: v, locked: !!to };
}

/** Разлики между две версии на декларацията (само променените клетки). */
export function declDiff(a: VatFiling["totals"], b: VatFiling["totals"], labels: Record<string, string> = {}) {
  if (!a || !b) return null;
  const keys = [...new Set([...Object.keys(a.decl), ...Object.keys(b.decl)])].sort();
  return keys.map((k) => ({ key: k, label: labels[k] ?? `Клетка ${k}`, before: a.decl[k] ?? 0, after: b.decl[k] ?? 0 })).filter((r) => r.before !== r.after);
}
