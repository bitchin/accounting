import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { ArrowLeftRight, ClipboardCheck, Factory, FileBarChart, History, PackageMinus, PackagePlus, Plus, Trash } from "lucide-react";
import { Badge, ButtonLink, Card, Explain, PageHeader, StatTile } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { listItems, listWarehouses } from "@/lib/stock";
import { deleteItem, deleteWarehouse, saveWarehouse } from "@/lib/stock-actions";
import { ITEM_TYPES } from "@/lib/stock-core";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";
import { q, td, tdn, th, typeTone } from "./ui";

export const dynamic = "force-dynamic";

const ACTIONS = [
  { type: "receipt", label: "Доставка", icon: PackagePlus },
  { type: "sale", label: "Продажба", icon: PackageMinus },
  { type: "production", label: "Производство", icon: Factory },
  { type: "scrap", label: "Брак / липси", icon: Trash },
  { type: "transfer", label: "Прехвърляне", icon: ArrowLeftRight },
] as const;

export default async function Stock({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; deleted?: string; warehouse?: string }> }) {
  const sp = await searchParams;
  const wh = Number(sp.warehouse) || undefined;
  const [items, whs] = await Promise.all([listItems({ warehouseId: wh }), listWarehouses()]);
  const total = items.reduce((s, i) => s + i.value, 0);
  const low = items.filter((i) => i.min_qty > 0 && i.qty < i.min_qty);
  return (
    <>
      <PageHeader title="Склад" subtitle="Стоки, материали и продукция: наличност, движения и себестойност" action={<div className="flex flex-wrap gap-2"><ExcelLink r="stock" params={{ w: sp.warehouse }} /><ButtonLink href="/stock/items/new"><Plus size={18} />Нов артикул</ButtonLink></div>} />
      <Notice err={sp.err} ok={(sp.saved && "Записано.") || (sp.deleted && "Изтрито.")} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 [&>*]:min-w-0">
        <StatTile label="Стойност на склада" value={money(total)} hint="по средна доставна цена" tone="amber" />
        <StatTile label="Артикули" value={items.length} hint={`${items.filter((i) => i.qty > 0).length} с наличност`} tone="sky" />
        <StatTile label="Под минимума" value={<span className={low.length ? "text-rose-700" : ""}>{low.length}</span>} hint={<span className="block truncate">{low.length ? low.map((i) => i.name).join(", ") : "всичко е наред"}</span>} tone={low.length ? "rose" : "emerald"} />
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {ACTIONS.map((a) => <Link key={a.type} href={`/stock/move?type=${a.type}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><a.icon size={16} />{a.label}</Link>)}
        <Link href="/stock/inventory" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><ClipboardCheck size={16} />Инвентаризация</Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="overflow-hidden">
          {whs.length > 1 && (
            <div className="flex flex-wrap gap-1 border-b border-slate-100 p-3">
              <Link href="/stock" className={"rounded-lg px-3 py-1 text-sm " + (!wh ? "bg-slate-900 text-white" : "hover:bg-slate-100")}>Всички складове</Link>
              {whs.map((w) => <Link key={w.id} href={`/stock?warehouse=${w.id}`} className={"rounded-lg px-3 py-1 text-sm " + (wh === w.id ? "bg-slate-900 text-white" : "hover:bg-slate-100")}>{w.name}</Link>)}
            </div>
          )}
          {items.length === 0 ? <p className="p-5 text-sm text-slate-500">Още няма артикули. Добавете първия, после запишете доставка.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr><th className={th}>Код</th><th className={th}>Артикул</th><th className={th}>Вид</th><th className={th + " text-right"}>Наличност</th><th className={th + " text-right"}>Ср. цена</th><th className={th + " text-right"}>Стойност</th><th className={th}><span className="sr-only">Действия</span></th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50/70">
                      <td className={td + " text-slate-500"}>{i.code}</td>
                      <td className={td}><Link href={`/stock/items/${i.id}`} className="font-medium hover:underline">{i.name}</Link>{i.min_qty > 0 && i.qty < i.min_qty && <span className="ml-2"><Badge tone="amber">под минимума</Badge></span>}</td>
                      <td className={td}><Badge tone={typeTone[i.type]}>{ITEM_TYPES[i.type].label}</Badge></td>
                      <td className={tdn}>{q(i.qty)} {i.unit}</td>
                      <td className={tdn}>{i.qty > 0 ? money(Math.round(i.value / i.qty)) : "—"}</td>
                      <td className={tdn + " font-semibold"}>{money(i.value)}</td>
                      <td className="px-2 py-2"><RowMenu label={`Действия за ${i.name}`} actions={itemActions(i)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Справки</h2>
            <div className="mt-3 space-y-2 text-sm">
              <Link href="/stock/movements" className="flex items-center gap-2 rounded-xl p-2 ring-1 ring-slate-200 hover:bg-slate-50"><History size={16} />Всички движения и разписки</Link>
              <Link href="/stock/reports" className="flex items-center gap-2 rounded-xl p-2 ring-1 ring-slate-200 hover:bg-slate-50"><FileBarChart size={16} />Наличности, оборотна ведомост</Link>
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold">Складове</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {whs.map((w) => (
                <li key={w.id} className="flex items-center gap-2 py-2">
                  <form action={saveWarehouse} className="flex flex-1 gap-2"><input type="hidden" name="id" value={w.id} /><input name="name" defaultValue={w.name} className={input + " h-9 text-sm"} /><button className="rounded-lg px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">Запиши</button></form>
                  {whs.length > 1 && <ConfirmDelete small action={deleteWarehouse} fields={{ id: w.id }} warning="Изтриване?" />}
                </li>
              ))}
            </ul>
            <form action={saveWarehouse} className="mt-3 flex gap-2"><input name="name" placeholder="Нов склад, напр. Магазин" className={input + " h-9 text-sm"} /><button className="shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white">Добави</button></form>
          </Card>
          <Explain title="Как работи складът">
            Всяка доставка увеличава наличността по доставна цена. При изписване (продажба, влагане в производство, брак) програмата взема средната цена на наличното количество в склада, така себестойността се смята сама. Не може да изпишете повече, отколкото имате.
          </Explain>
        </div>
      </div>
    </>
  );
}

function itemActions(i: { id: number; name: string; moves: number }): RowAction[] {
  const a: RowAction[] = [
    { label: "Карта и редакция", href: `/stock/items/${i.id}`, icon: "edit" },
    { label: "Доставка", href: `/stock/move?type=receipt`, icon: "stock" },
    { label: "Продажба", href: `/stock/move?type=sale`, icon: "pay" },
    { label: "Движения на артикула", href: `/stock/movements?item=${i.id}`, icon: "view" },
  ];
  if (i.moves === 0) a.push({ label: "Изтрий", action: deleteItem, fields: { id: i.id }, danger: true, confirm: `Артикулът „${i.name}“ ще бъде изтрит.` });
  return a;
}
