import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import { getMove } from "@/lib/stock";
import { deleteMove } from "@/lib/stock-actions";
import { docEntries, getCompany } from "@/lib/queries";
import { longDate, money } from "@/lib/format";
import { q, td, tdn, th } from "../../ui";
import Letterhead from "@/components/Letterhead";

export const dynamic = "force-dynamic";

const DOC: Record<string, string> = { receipt: "Стокова разписка (приход)", sale: "Стокова разписка (разход)", production: "Протокол за производство", scrap: "Протокол за брак / липси", inventory: "Инвентаризационен опис – разлики", transfer: "Стокова разписка (прехвърляне)" };

export default async function MoveDoc({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; new?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const m = await getMove(id);
  if (!m) notFound();
  const [co, gl] = await Promise.all([getCompany(), docEntries("stock", id)]);
  const shown = m.type === "transfer" ? m.lines.filter((l) => l.qty > 0) : m.lines;
  const total = shown.reduce((s, l) => s + Math.abs(l.amount), 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Link href="/stock/movements" className="mr-auto inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Движения</Link>
        <PrintButton />
        {m.is_last ? <ConfirmDelete action={deleteMove} fields={{ id }} label="Изтрий" warning="Движението и счетоводният запис ще бъдат изтрити." />
          : <span className="text-xs text-slate-500">Има по-нови движения на тези артикули, затова не може да се изтрие.</span>}
      </div>
      <div className="print:hidden"><Notice err={sp.err} ok={sp.new && "Движението е записано."} /></div>
      <Card className="mx-auto max-w-3xl p-6 print:max-w-none print:shadow-none print:ring-0 md:p-10">
        <Letterhead />
        <div className="flex flex-wrap justify-between gap-4 text-sm">
          <div className="lh-hide"><p className="font-semibold">{co.name}</p><p className="text-slate-600">ЕИК {co.eik}{co.address ? ` · ${co.address}` : ""}</p></div>
          <div className="text-right"><p>№ {String(id).padStart(6, "0")}</p><p className="text-slate-600">{longDate(m.date)}</p></div>
        </div>
        <h1 className="mt-6 text-center text-xl font-semibold">{DOC[m.type]}</h1>
        <p className="mt-1 text-center text-sm text-slate-600">{m.warehouse}{m.to_warehouse ? ` → ${m.to_warehouse}` : ""}{m.invoice_number ? ` · към фактура № ${m.invoice_number}` : ""}</p>
        {m.note && <p className="mt-2 text-center text-sm">{m.note}</p>}
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-300"><tr><th className={th}>#</th><th className={th}>Код</th><th className={th}>Артикул</th><th className={th}>Мярка</th><th className={th + " text-right"}>Количество</th><th className={th + " text-right"}>Ед. цена</th><th className={th + " text-right"}>Стойност</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((l, k) => (
                <tr key={l.id}>
                  <td className={td}>{k + 1}</td><td className={td}>{l.code}</td>
                  <td className={td}>{l.name}{m.type === "production" && <span className="text-slate-500"> {l.qty > 0 ? "(произведено)" : "(вложено)"}</span>}{m.type === "inventory" && <span className="text-slate-500"> {l.qty > 0 ? "(излишък)" : "(липса)"}</span>}</td>
                  <td className={td}>{l.unit}</td>
                  <td className={tdn}>{q(Math.abs(l.qty))}</td>
                  <td className={tdn}>{money(Math.round(Math.abs(l.amount) / Math.abs(l.qty)))}</td>
                  <td className={tdn}>{money(Math.abs(l.amount))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-300"><tr><td colSpan={6} className={td + " text-right font-semibold"}>{m.type === "production" ? "Общо (вход + изход)" : "Общо"}</td><td className={tdn + " font-semibold"}>{money(total)}</td></tr></tfoot>
          </table>
        </div>
        <div className="mt-12 grid grid-cols-2 gap-8 text-sm"><p className="border-t border-slate-400 pt-1">Предал: </p><p className="border-t border-slate-400 pt-1">Приел: </p></div>
        {gl.length > 0 && (
          <div className="mt-8 print:hidden">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Счетоводен запис</p>
            <ul className="space-y-1 text-sm">{gl.map((e, k) => <li key={k} className="grid grid-cols-[1fr_auto_auto] gap-3 tabular-nums"><span className="truncate">{e.account} {e.name}</span><span className="w-24 text-right">{e.debit ? money(e.debit) : ""}</span><span className="w-24 text-right">{e.credit ? money(e.credit) : ""}</span></li>)}</ul>
          </div>
        )}
      </Card>
    </>
  );
}
