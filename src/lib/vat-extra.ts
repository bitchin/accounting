// Коефициент за частичен данъчен кредит (чл. 73 ЗДДС) и внос по митническа декларация.
import type { PGlite } from "@electric-sql/pglite";

type Q = Pick<PGlite, "query">;

/** Закръгляне на коефициента до втория знак в посока към по-голямото (чл. 73, ал. 5). */
export const roundCoef = (x: number) => Math.min(1, Math.ceil(x * 100 - 1e-9) / 100);

/** Годишен коефициент: доставки с право на кредит / всички доставки (облагаеми + освободени) за годината. */
export async function annualCoef(pg: Q, year: number) {
  const { rows } = await pg.query<{ taxable: number; exempt: number }>(`
    select coalesce(sum(case when l.vat_rate > 0 or l.vat_reason in ('vod','export','other0') then l.net end),0)::int taxable,
      coalesce(sum(case when l.vat_rate = 0 and (l.vat_reason is null or l.vat_reason = 'exempt') then l.net end),0)::int exempt
    from invoice_lines l join invoices i on i.id=l.invoice_id
    where i.kind='out' and i.annulled_at is null and i.date between $1 and $2`, [`${year}-01-01`, `${year}-12-31`]);
  const { taxable, exempt } = rows[0];
  const total = taxable + exempt;
  return { taxable, exempt, total, raw: total ? taxable / total : 1, coef: total ? roundCoef(taxable / total) : 1 };
}

/** ДДС по покупки с частичен кредит за годината (по месеци). */
export async function partialVat(pg: Q, year: number) {
  const { rows } = await pg.query<{ m: number; base: number; vat: number }>(`
    select extract(month from i.date)::int m, coalesce(sum(l.net),0)::int base, coalesce(sum(l.vat),0)::int vat
    from invoice_lines l join invoices i on i.id=l.invoice_id
    where i.kind='in' and i.annulled_at is null and i.partial_credit and i.date between $1 and $2 group by 1 order by 1`, [`${year}-01-01`, `${year}-12-31`]);
  return rows;
}
