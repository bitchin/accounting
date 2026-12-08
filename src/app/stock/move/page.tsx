import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { listItems, listWarehouses, purchaseInvoicesForStock, salesInvoice, stockByWarehouse } from "@/lib/stock";
import { MOVE_TYPES } from "@/lib/stock-core";
import { NOW } from "@/lib/queries";
import MoveForm from "./MoveForm";

export const dynamic = "force-dynamic";

const HELP: Record<string, [string, string]> = {
  receipt: ["Доставка", "Заприхождавате купени стоки или материали. Ако фактурата е въведена като разход, програмата я прехвърля от разходите в склада (Дт 30x / Кт сметката на разхода). Ако фактурата ще дойде по-късно, записва се задължение към доставчика (Кт 401)."],
  sale: ["Продажба / изписване", "Изписвате продадени стоки или продукция по средната им цена. Себестойността намалява прихода от продажби (Дт 704 / Кт 304 за стоки, Дт 702 / Кт 303 за продукция), така печалбата е вярна. Изписани материали отиват в разходите (Дт 601 / Кт 302)."],
  production: ["Производство", "Изписвате вложените материали (Дт 611 / Кт 302) и заприхождавате готовата продукция по сумата им (Дт 303 / Кт 611)."],
  scrap: ["Брак и липси", "Изписвате развалени, повредени или липсващи количества. Стойността им става разход (Дт 609 / Кт 30x)."],
  transfer: ["Прехвърляне", "Местите количества от един склад в друг. Стойността се пренася по средна цена, без счетоводен запис."],
};

export default async function Move({ searchParams }: { searchParams: Promise<{ type?: string; invoice?: string; err?: string }> }) {
  const sp = await searchParams;
  const type = sp.type && sp.type in HELP ? sp.type : "receipt";
  const [items, whs, hand, invoices, inv] = await Promise.all([listItems(), listWarehouses(), stockByWarehouse(), purchaseInvoicesForStock(), sp.invoice ? salesInvoice(Number(sp.invoice)) : null]);
  const saleInv = type === "sale" && inv?.kind === "out" ? inv : null;
  return (
    <>
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title={HELP[type][0]} subtitle={saleInv ? `Изписване по фактура № ${saleInv.number} за ${saleInv.party}: ${saleInv.description}` : "Ново движение в склада"} />
      <div className="mb-4 flex gap-1 overflow-x-auto pb-1">
        {Object.keys(HELP).map((k) => <Link key={k} href={`/stock/move?type=${k}`} className={cx("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm", k === type ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50")}>{MOVE_TYPES[k as keyof typeof MOVE_TYPES]}</Link>)}
        <Link href="/stock/inventory" className="whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-slate-200 hover:bg-slate-50">Инвентаризация</Link>
      </div>
      <Notice err={sp.err} />
      {type === "transfer" && whs.length < 2 && <Notice err="Имате само един склад. Добавете втори от страницата „Склад“." />}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5">
          {items.length === 0 ? <p className="text-sm text-slate-500">Първо <Link href="/stock/items/new" className="font-semibold text-emerald-700">добавете артикул</Link>.</p>
            : <MoveForm key={type} type={type} items={items} warehouses={whs} hand={hand} invoices={invoices} saleInvoice={saleInv} defaultInvoice={type === "receipt" ? Number(sp.invoice) || undefined : undefined} today={NOW.date} />}
        </Card>
        <Explain title="Какво ще се запише">{HELP[type][1]}</Explain>
      </div>
    </>
  );
}
