/** Фактури по касова отчетност с плащане за избрания период. */
export function cashInvoicesQuery(select: string, deferrable: string) {
  return `${select.replace("i.partial_credit", `i.partial_credit,
      coalesce((select sum(amount) from payments x where x.invoice_id=i.id and x.date < $1 and x.money_account not in ('624','724')),0)::int before,
      coalesce((select sum(amount) from payments x where x.invoice_id=i.id and x.date <= $2 and x.money_account not in ('624','724')),0)::int upto`)}
      where i.annulled_at is null and i.date <= $2 and ${deferrable} and exists (select 1 from payments x where x.invoice_id=i.id and x.date between $1 and $2 and x.money_account not in ('624','724'))
      order by i.date, i.id`;
}
