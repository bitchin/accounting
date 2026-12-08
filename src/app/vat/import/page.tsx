import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { deleteImport, saveImport } from "@/lib/vat-extra-actions";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

export default async function Imports({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; edit?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const rows = (await pg.query<{ id: number; number: string; date: string; description: string; base: number; vat: number; paid: number }>(`
    select i.id, i.number, i.date::text, i.description, coalesce((select sum(net) from invoice_lines l where l.invoice_id=i.id),0)::int base, i.vat,
      coalesce((select sum(amount) from payments where invoice_id=i.id),0)::int paid
    from invoices i where i.doc_type='customs' order by i.date desc, i.id desc`)).rows;
  return (
    <>
      <Link href="/vat" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />ДДС</Link>
      <PageHeader title="Внос на стоки извън ЕС" subtitle="ДДС по митнически декларации: влиза в дневника за покупките като документ вид 07" />
      <Notice err={sp.err || (sp.edit && "Митническата декларация не се редактира като фактура. Изтрийте я и я въведете отново.")} ok={sp.saved && "Декларацията е записана и осчетоводена."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="font-semibold">Митнически декларации</h2>
          {rows.length === 0 ? <p className="mt-2 text-sm text-slate-500">Още няма въведени.</p> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="min-w-0"><Link href={`/invoices/${r.id}`} className="font-medium hover:underline">МД № {r.number}</Link><span className="block text-xs text-slate-500">{shortDate(r.date)} {r.date.slice(0, 4)} · {r.description} · основа {money(r.base)}</span></span>
                  <span className="flex items-center gap-2"><span className="text-right tabular-nums"><b>{money(r.vat)}</b><span className="block text-xs text-slate-500">{r.paid >= r.vat ? "платен" : "за плащане към митницата"}</span></span>
                    {r.paid === 0 && <ConfirmDelete small action={deleteImport} fields={{ id: r.id }} label="Изтрий" warning="Записите ще се изтрият." />}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Нова митническа декларация</h2>
            <form action={saveImport} className="mt-3 grid grid-cols-2 gap-3">
              <label className="col-span-2 text-sm">Номер (MRN)<input name="number" required placeholder="напр. 26BG002005H0012345" className={input + " mt-1"} /></label>
              <label className="text-sm">Дата<DateInput name="date" required defaultValue={NOW.date} className={input + " mt-1"} /></label>
              <label className="text-sm">Данъчна основа, €<input name="base" required inputMode="decimal" className={input + " mt-1"} /></label>
              <label className="text-sm">ДДС, €<input name="vat" required inputMode="decimal" className={input + " mt-1"} /></label>
              <label className="col-span-2 text-sm">Стоки<input name="description" placeholder="напр. Опаковъчна машина от Китай" className={input + " mt-1"} /></label>
              <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Запиши</button>
            </form>
          </Card>
          <Explain title="Как се осчетоводява">
            Основата е митническата стойност плюс мито и разходите до границата, както е в декларацията. Тук се записва само ДДС (Дт 4531 / Кт 401 към Агенция „Митници“). Фактурата на доставчика и митото се въвеждат отделно като покупка. Платете ДДС от „<Go href="/bank/new">Банка</Go>“, като изберете документа.
          </Explain>
        </div>
      </div>
    </>
  );
}
