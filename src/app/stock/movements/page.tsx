import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge, Card, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { listItems, listMoves, listWarehouses } from "@/lib/stock";
import { MOVE_TYPES } from "@/lib/stock-core";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteMove } from "@/lib/stock-actions";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import { td, tdn, th } from "../ui";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Movements({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; type?: string; item?: string; warehouse?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const [moves, items, whs] = await Promise.all([
    listMoves({ from: sp.from, to: sp.to, type: sp.type || undefined, itemId: Number(sp.item) || undefined, warehouseId: Number(sp.warehouse) || undefined }), listItems(), listWarehouses()]);
  return (
    <>
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title="Движения в склада" subtitle="Доставки, продажби, производство, брак, инвентаризации и прехвърляния" />
      <Notice ok={sp.deleted && "Движението е изтрито и записите в счетоводството са премахнати."} />
      <Card className="mb-4 p-4">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6 [&>*]:min-w-0">
          <DateInput name="from" defaultValue={sp.from} className={input} aria-label="От дата" />
          <DateInput name="to" defaultValue={sp.to} className={input} aria-label="До дата" />
          <select name="type" defaultValue={sp.type ?? ""} className={input}><option value="">Всички видове</option>{Object.entries(MOVE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select name="item" defaultValue={sp.item ?? ""} className={input}><option value="">Всички артикули</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <select name="warehouse" defaultValue={sp.warehouse ?? ""} className={input}><option value="">Всички складове</option>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <button className="h-12 rounded-xl bg-slate-900 text-sm font-semibold text-white">Филтрирай</button>
        </form>
      </Card>
      <Card className="overflow-hidden">
        {moves.length === 0 ? <p className="p-5 text-sm text-slate-500">Няма движения по тези условия.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50"><tr><th className={th}>№</th><th className={th}>Дата</th><th className={th}>Вид</th><th className={th}>Склад</th><th className={th}>Документ / бележка</th><th className={th + " text-right"}>Редове</th><th className={th + " text-right"}>Стойност</th><th className={th}><span className="sr-only">Действия</span></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {moves.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className={td}><Link href={`/stock/movements/${m.id}`} className="font-medium text-emerald-700 hover:underline">{m.id}</Link></td>
                    <td className={td}>{shortDate(m.date)} {m.date.slice(0, 4)}</td>
                    <td className={td}><Link href={`/stock/movements/${m.id}`} className="hover:underline">{MOVE_TYPES[m.type]}</Link></td>
                    <td className={td}>{m.warehouse}{m.to_warehouse ? ` → ${m.to_warehouse}` : ""}</td>
                    <td className={td + " max-w-xs truncate text-slate-600"}>{m.invoice_number ? <Badge tone="sky">ф-ра {m.invoice_number}</Badge> : m.source === "401" && m.type === "receipt" ? <Badge tone="amber">чака фактура</Badge> : null} {m.note}</td>
                    <td className={tdn}>{m.lines}</td>
                    <td className={tdn + " font-semibold"}>{money(m.value)}</td>
                    <td className="px-2 py-2"><RowMenu label={`Действия за движение ${m.id}`} actions={[
                      { label: "Отвори и печат", href: `/stock/movements/${m.id}`, icon: "print" },
                      ...(m.invoice_id ? [{ label: `Фактура ${m.invoice_number ?? ""}`, href: `/invoices/${m.invoice_id}`, icon: "doc" } as RowAction] : []),
                      ...(m.is_last ? [{ label: "Изтрий", action: deleteMove, fields: { id: m.id }, danger: true, confirm: "Движението и счетоводният запис ще бъдат изтрити." } as RowAction] : []),
                    ]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
