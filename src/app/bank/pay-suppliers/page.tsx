import Link from "next/link";
import { ArrowLeft, FileDown } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { getCompany } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

export default async function PaySuppliers() {
  const pg = await db();
  const company = await getCompany();
  const rows = (await pg.query<{ id: number; number: string; due: string; party: string; iban: string | null; left: number }>(`
    select i.id, i.number, i.due::text, p.name party, p.iban,
      (i.net + i.vat - coalesce((select sum(amount) from payments x where x.invoice_id=i.id),0)
        - coalesce((select sum(o.amount) from offsets o where o.in_invoice_id=i.id),0)
        - coalesce((select sum(c.net + c.vat) from invoices c where c.ref_invoice_id=i.id and c.doc_type='credit' and c.annulled_at is null),0))::int left
    from invoices i join parties p on p.id=i.party_id
    where i.kind='in' and i.doc_type in ('invoice','debit') and i.annulled_at is null and i.rc_type is null
    order by i.due, i.id`)).rows.filter((r) => r.left > 0);
  return (
    <>
      <Link href="/bank" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Банка</Link>
      <PageHeader title="Плащане към доставчици" subtitle="Изберете фактурите и изтеглете файл за масово плащане от онлайн банкирането" />
      {!company.iban && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Липсва IBAN на фирмата. Попълнете го в „<Go href="/settings">Данни за фирмата</Go>“, за да изтеглите файл за банката.</p>}
      {rows.length === 0 ? <Card className="p-5 text-sm text-slate-600">Няма неплатени фактури към доставчици.</Card> : (
        <form action="/bank/pay-suppliers/file" className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
          <Card className="divide-y divide-slate-100">
            {rows.map((r) => (
              <label key={r.id} className="flex items-center gap-3 p-4 md:px-5">
                <input type="checkbox" name="id" value={r.id} defaultChecked={!!r.iban} disabled={!r.iban} className="h-5 w-5 accent-emerald-600" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.party}</span>
                  <span className="block truncate text-sm text-slate-500">ф-ра {r.number} · падеж {shortDate(r.due)} {r.due.slice(0, 4)}{r.due < new Date().toISOString().slice(0, 10) && " · просрочена"}</span>
                  {!r.iban && <Link href="/parties" className="text-xs font-medium text-amber-700 underline">Няма IBAN в картона на доставчика</Link>}
                </span>
                <span className="font-semibold tabular-nums">{money(r.left)}</span>
              </label>
            ))}
          </Card>
          <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">Изтегляне</h2>
              <div className="flex flex-col gap-2">
                <button name="fmt" value="xml" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><FileDown size={18} />Файл SEPA (pain.001 XML)</button>
                <button name="fmt" value="csv" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileDown size={18} />Таблица CSV</button>
              </div>
              <Badge tone="amber">Преди качване проверете файла в банката</Badge>
            </Card>
            <Explain title="Какво става после">
              Файлът не записва плащания в програмата. След като банката изпълни превода, <Go href="/bank/import">качете извлечението</Go> от „Банка“ и фактурите се отбелязват като платени сами.
            </Explain>
          </div>
        </form>
      )}
    </>
  );
}
