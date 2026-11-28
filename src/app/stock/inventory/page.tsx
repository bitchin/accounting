import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import PrintButton from "@/components/PrintButton";
import { listItems, listWarehouses } from "@/lib/stock";
import { postInventory } from "@/lib/stock-actions";
import { NOW } from "@/lib/queries";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";
import { q, td, tdn, th } from "../ui";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Inventory({ searchParams }: { searchParams: Promise<{ warehouse?: string; err?: string }> }) {
  const sp = await searchParams;
  const whs = await listWarehouses();
  const wh = whs.find((w) => w.id === Number(sp.warehouse)) ?? whs[0];
  const items = await listItems({ warehouseId: wh.id });
  return (
    <>
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title="Инвентаризация" subtitle={`Преброяване на наличностите · ${wh.name}`} action={<span className="print:hidden"><PrintButton /></span>} />
      {whs.length > 1 && <div className="mb-4 flex gap-1 print:hidden">{whs.map((w) => <Link key={w.id} href={`/stock/inventory?warehouse=${w.id}`} className={cx("rounded-lg px-3 py-1.5 text-sm", w.id === wh.id ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200")}>{w.name}</Link>)}</div>}
      <div className="print:hidden"><Notice err={sp.err} /></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px] [&>*]:min-w-0">
        <Card className="overflow-hidden">
          <form action={postInventory}>
            <input type="hidden" name="warehouse_id" value={wh.id} />
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 print:hidden [&>*]:min-w-0">
              <label className="block text-sm">Дата на преброяването<DateInput name="date" defaultValue={NOW.date} required className={input + " mt-1"} /></label>
              <label className="block text-sm">Бележка<input name="note" placeholder="напр. Годишна инвентаризация" className={input + " mt-1"} /></label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr><th className={th}>Код</th><th className={th}>Артикул</th><th className={th + " text-right"}>По програмата</th><th className={th + " text-right"}>Ср. цена</th><th className={th}>Преброено</th><th className={th}>Цена при липса на оценка, €</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td className={td + " text-slate-500"}>{i.code}</td>
                      <td className={td}>{i.name}</td>
                      <td className={tdn}>{q(i.qty)} {i.unit}</td>
                      <td className={tdn}>{i.qty > 0 ? money(Math.round(i.value / i.qty)) : "—"}</td>
                      <td className="px-3 py-1"><input type="hidden" name="item" value={i.id} /><input name="counted" inputMode="decimal" placeholder="—" className={input + " h-10 w-28 print:ring-0"} /></td>
                      <td className="px-3 py-1"><input name="inventory_cost" inputMode="decimal" aria-label={`Цена за ${i.name}`} placeholder="—" className={input + " h-10 w-28 print:ring-0"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 p-4 print:hidden"><button className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 sm:w-auto sm:px-6">Запиши разликите</button></div>
          </form>
        </Card>
        <div className="print:hidden">
          <Explain title="Как се прави">
            Отпечатайте листа, пребройте какво има физически и попълнете колоната „Преброено“. Празните редове не се променят. Липсите се оценяват по средна цена и стават разход (Дт 609), а излишъците — приход (Кт 709). Ако няма средна цена за излишък, въведете обоснована единична цена; при налична средна цена се използва тя.
          </Explain>
        </div>
      </div>
    </>
  );
}
