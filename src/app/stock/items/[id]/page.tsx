import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge, Card, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getItem, itemCard, listItems, listWarehouses } from "@/lib/stock";
import { deleteItem } from "@/lib/stock-actions";
import { ITEM_TYPES, MOVE_TYPES } from "@/lib/stock-core";
import { money, shortDate } from "@/lib/format";
import ItemForm from "../ItemForm";
import { q, td, tdn, th, typeTone } from "../../ui";

export const dynamic = "force-dynamic";

export default async function Item({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const item = await getItem(id);
  if (!item) notFound();
  const [card, whs] = await Promise.all([itemCard(id, "2000-01-01", "2999-12-31"), listWarehouses()]);
  const perWh = whs.length > 1 ? await Promise.all(whs.map(async (w) => ({ w, i: (await listItems({ warehouseId: w.id })).find((x) => x.id === id)! }))) : [];
  return (
    <>
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title={item.name} subtitle={`${item.code} · ${ITEM_TYPES[item.type].label} · наличност ${q(item.qty)} ${item.unit} за ${money(item.value)}`} />
      <Notice err={sp.err} ok={sp.saved && "Артикулът е записан."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px] [&>*]:min-w-0">
        <div className="space-y-6">
          {perWh.length > 0 && (
            <Card className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">{perWh.map(({ w, i }) => <div key={w.id}><p className="text-xs uppercase tracking-wide text-slate-500">{w.name}</p><p className="font-semibold tabular-nums">{q(i.qty)} {item.unit} · {money(i.value)}</p></div>)}</Card>
          )}
          <Card className="overflow-hidden">
            <h2 className="p-5 pb-2 font-semibold">Карта на артикула <Badge tone={typeTone[item.type]}>сметка {ITEM_TYPES[item.type].account}</Badge></h2>
            {card.length === 0 ? <p className="p-5 pt-0 text-sm text-slate-500">Още няма движения.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50"><tr><th className={th}>Дата</th><th className={th}>Движение</th><th className={th + " text-right"}>Вход</th><th className={th + " text-right"}>Изход</th><th className={th + " text-right"}>Стойност</th><th className={th + " text-right"}>Наличност</th><th className={th + " text-right"}>Ср. цена</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {card.map((c, k) => (
                      <tr key={k}>
                        <td className={td}>{shortDate(c.date)} {c.date.slice(0, 4)}</td>
                        <td className={td}><Link href={`/stock/movements/${c.move_id}`} className="hover:underline">{MOVE_TYPES[c.type]} №{c.move_id}</Link>{whs.length > 1 && <span className="text-slate-500"> · {c.warehouse}</span>}</td>
                        <td className={tdn}>{c.qty > 0 ? q(c.qty) : ""}</td>
                        <td className={tdn}>{c.qty < 0 ? q(-c.qty) : ""}</td>
                        <td className={tdn}>{money(c.amount)}</td>
                        <td className={tdn + " font-medium"}>{q(c.bal_q)}</td>
                        <td className={tdn}>{c.bal_q > 0 ? money(Math.round(c.bal_v / c.bal_q)) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="p-5"><h2 className="mb-3 font-semibold">Данни</h2><ItemForm item={item} /></Card>
          {item.moves === 0 ? <ConfirmDelete action={deleteItem} fields={{ id }} label="Изтрий артикула" warning="Артикулът ще бъде изтрит." />
            : <p className="text-xs text-slate-500">Артикул с движения не може да се изтрие.</p>}
        </div>
      </div>
    </>
  );
}
