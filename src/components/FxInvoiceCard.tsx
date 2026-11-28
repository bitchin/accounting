import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { fmtCur, fmtRate } from "@/lib/fx";
import { settleFx } from "@/lib/fx-actions";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

/** Карта за фактура във валута: сума във валута, курс, преоценки и окончателна курсова разлика. */
export default async function FxInvoiceCard({ id }: { id: number }) {
  const pg = await db();
  const r = (await pg.query<{ kind: "out" | "in"; currency: string; fx_rate: string; cur_total: number | null; total: number; paid: number; reval: number; settled: number }>(`
    select kind, currency, fx_rate::text, cur_total, (net+vat)::int total,
      coalesce((select sum(amount) from payments where invoice_id=i.id and money_account not in ('624','724')),0)::int paid,
      coalesce((select sum(diff) from fx_reval_lines where invoice_id=i.id),0)::int reval,
      (select count(*) from payments where invoice_id=i.id and money_account in ('624','724'))::int settled
    from invoices i where id=$1`, [id])).rows[0];
  if (!r || r.currency === "EUR" || r.cur_total == null) return null;
  const remaining = r.total + r.reval - r.paid;
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Във валута</h2>
      <div className="mt-2 space-y-1 text-sm">
        <p className="flex justify-between gap-3"><span className="text-slate-600">Сума</span><b className="tabular-nums">{fmtCur(r.cur_total, r.currency)}</b></p>
        <p className="flex justify-between gap-3"><span className="text-slate-600">Курс към датата</span><span className="tabular-nums">1 € = {fmtRate(Number(r.fx_rate))} {r.currency}</span></p>
        {r.reval !== 0 && <p className="flex justify-between gap-3"><span className="text-slate-600">Преоценки</span><span className="tabular-nums">{r.reval > 0 ? "+" : "−"}{money(Math.abs(r.reval))}</span></p>}
        <p className="flex justify-between gap-3"><span className="text-slate-600">Платено в евро</span><span className="tabular-nums">{money(r.paid)}</span></p>
      </div>
      {r.settled > 0 ? <p className="mt-3 text-sm text-emerald-800">Курсовата разлика е записана. Фактурата е уредена.</p>
        : r.paid > 0 && remaining !== 0 ? (
          <form action={settleFx} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
            <input type="hidden" name="invoice_id" value={id} />
            <p className="text-sm text-slate-600">Ако {r.kind === "out" ? "клиентът е платил" : "сте платили"} цялата сума във валута, остатъкът от {money(Math.abs(remaining))} е курсова {(r.kind === "out" ? remaining > 0 : remaining < 0) ? "загуба (сметка 624)" : "печалба (сметка 724)"}.</p>
            <DateInput name="date" defaultValue={NOW.date} className={input} />
            <button className="h-10 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Плащането е окончателно</button>
          </form>
        ) : null}
    </Card>
  );
}
