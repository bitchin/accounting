import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, PageHeader, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { itemCard, listItems, listWarehouses, turnover } from "@/lib/stock";
import { ITEM_TYPES, MOVE_TYPES } from "@/lib/stock-core";
import { NOW, getCompany } from "@/lib/queries";
import { longDate, money } from "@/lib/format";
import { input } from "@/lib/styles";
import { q, td, tdn, th } from "../ui";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const TABS = { balance: "Наличности към дата", turnover: "Оборотна ведомост", item: "Движение на артикул" } as const;

export default async function Reports({ searchParams }: { searchParams: Promise<{ r?: string; date?: string; from?: string; to?: string; warehouse?: string; item?: string }> }) {
  const sp = await searchParams;
  const r = (sp.r && sp.r in TABS ? sp.r : "balance") as keyof typeof TABS;
  const date = sp.date || NOW.date, from = sp.from || `${NOW.year}-${String(NOW.month).padStart(2, "0")}-01`, to = sp.to || NOW.date;
  const wh = Number(sp.warehouse) || undefined;
  const [whs, co, all] = await Promise.all([listWarehouses(), getCompany(), listItems()]);
  const itemId = Number(sp.item) || all[0]?.id;
  const whName = wh ? whs.find((w) => w.id === wh)?.name : "всички складове";
  return (
    <>
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title="Складови справки" subtitle={`${co.name} · ${whName}`} action={<span className="print:hidden"><PrintButton word={false} /></span>} />
      <div className="mb-4 flex gap-1 overflow-x-auto pb-1 print:hidden">
        {Object.entries(TABS).map(([k, l]) => <Link key={k} href={`/stock/reports?r=${k}`} className={cx("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm", k === r ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50")}>{l}</Link>)}
      </div>
      <Card className="mb-4 p-4 print:hidden">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
          <input type="hidden" name="r" value={r} />
          {r === "balance" ? <DateInput name="date" defaultValue={date} className={input} aria-label="Към дата" /> : <>
            <DateInput name="from" defaultValue={from} className={input} aria-label="От" /><DateInput name="to" defaultValue={to} className={input} aria-label="До" /></>}
          {r === "item" && <select name="item" defaultValue={itemId} className={input}>{all.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>}
          <select name="warehouse" defaultValue={sp.warehouse ?? ""} className={input}><option value="">Всички складове</option>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <button className="h-12 rounded-xl bg-slate-900 text-sm font-semibold text-white">Покажи</button>
        </form>
      </Card>
      <Card className="overflow-hidden">
        <h2 className="p-5 pb-3 font-semibold">{TABS[r]} · {r === "balance" ? longDate(date) : `${longDate(from)} – ${longDate(to)}`}</h2>
        <div className="overflow-x-auto">{r === "balance" ? <Balance date={date} wh={wh} /> : r === "turnover" ? <Turnover from={from} to={to} wh={wh} /> : itemId ? <ItemMoves id={itemId} from={from} to={to} wh={wh} /> : null}</div>
      </Card>
    </>
  );
}

async function Balance({ date, wh }: { date: string; wh?: number }) {
  const rows = (await listItems({ date, warehouseId: wh })).filter((i) => i.qty !== 0 || i.value !== 0);
  const groups = (Object.keys(ITEM_TYPES) as (keyof typeof ITEM_TYPES)[]).map((t) => ({ t, rows: rows.filter((r) => r.type === t) })).filter((g) => g.rows.length);
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50"><tr><th className={th}>Код</th><th className={th}>Артикул</th><th className={th + " text-right"}>Количество</th><th className={th + " text-right"}>Ср. цена</th><th className={th + " text-right"}>Стойност</th></tr></thead>
      {groups.map((g) => (
        <tbody key={g.t} className="divide-y divide-slate-100">
          <tr className="bg-slate-50/60"><td colSpan={5} className={td + " font-semibold"}>{ITEM_TYPES[g.t].label} (сметка {ITEM_TYPES[g.t].account})</td></tr>
          {g.rows.map((i) => <tr key={i.id}><td className={td + " text-slate-500"}>{i.code}</td><td className={td}>{i.name}</td><td className={tdn}>{q(i.qty)} {i.unit}</td><td className={tdn}>{i.qty ? money(Math.round(i.value / i.qty)) : "—"}</td><td className={tdn}>{money(i.value)}</td></tr>)}
          <tr><td colSpan={4} className={td + " text-right text-slate-600"}>Общо {ITEM_TYPES[g.t].label.toLowerCase()}</td><td className={tdn + " font-semibold"}>{money(g.rows.reduce((s, i) => s + i.value, 0))}</td></tr>
        </tbody>
      ))}
      <tfoot className="border-t border-slate-300"><tr><td colSpan={4} className={td + " text-right font-semibold"}>Всичко</td><td className={tdn + " font-semibold"}>{money(rows.reduce((s, i) => s + i.value, 0))}</td></tr></tfoot>
    </table>
  );
}

async function Turnover({ from, to, wh }: { from: string; to: string; wh?: number }) {
  const rows = (await turnover(from, to, wh)).filter((r) => r.q0 || r.qin || r.qout || r.v1);
  const sum = (k: "v0" | "vin" | "vout" | "v1") => money(rows.reduce((s, r) => s + r[k], 0));
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50">
        <tr><th className={th} rowSpan={2}>Артикул</th><th className={th + " text-center"} colSpan={2}>Начално салдо</th><th className={th + " text-center"} colSpan={2}>Вход</th><th className={th + " text-center"} colSpan={2}>Изход</th><th className={th + " text-center"} colSpan={2}>Крайно салдо</th></tr>
        <tr>{[0, 1, 2, 3].flatMap((k) => [<th key={`q${k}`} className={th + " text-right"}>к-во</th>, <th key={`v${k}`} className={th + " text-right"}>стойност</th>])}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.id}><td className={td}>{r.code} · {r.name} <span className="text-slate-500">({r.unit})</span></td>
            <td className={tdn}>{q(r.q0)}</td><td className={tdn}>{money(r.v0)}</td><td className={tdn}>{q(r.qin)}</td><td className={tdn}>{money(r.vin)}</td>
            <td className={tdn}>{q(r.qout)}</td><td className={tdn}>{money(r.vout)}</td><td className={tdn + " font-medium"}>{q(r.q1)}</td><td className={tdn + " font-medium"}>{money(r.v1)}</td></tr>
        ))}
      </tbody>
      <tfoot className="border-t border-slate-300 font-semibold"><tr><td className={td}>Общо</td><td /><td className={tdn}>{sum("v0")}</td><td /><td className={tdn}>{sum("vin")}</td><td /><td className={tdn}>{sum("vout")}</td><td /><td className={tdn}>{sum("v1")}</td></tr></tfoot>
    </table>
  );
}

async function ItemMoves({ id, from, to, wh }: { id: number; from: string; to: string; wh?: number }) {
  const rows = await itemCard(id, from, to, wh);
  if (!rows.length) return <p className="p-5 pt-0 text-sm text-slate-500">Няма движения за периода.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50"><tr><th className={th}>Дата</th><th className={th}>Документ</th><th className={th}>Склад</th><th className={th + " text-right"}>Вход</th><th className={th + " text-right"}>Изход</th><th className={th + " text-right"}>Стойност</th><th className={th + " text-right"}>Наличност</th><th className={th + " text-right"}>Стойност на наличността</th></tr></thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((c, k) => <tr key={k}><td className={td}>{c.date.split("-").reverse().join(".")}</td><td className={td}><Link href={`/stock/movements/${c.move_id}`} className="hover:underline">{MOVE_TYPES[c.type]} №{c.move_id}</Link></td><td className={td}>{c.warehouse}</td>
          <td className={tdn}>{c.qty > 0 ? q(c.qty) : ""}</td><td className={tdn}>{c.qty < 0 ? q(-c.qty) : ""}</td><td className={tdn}>{money(c.amount)}</td><td className={tdn}>{q(c.bal_q)}</td><td className={tdn}>{money(c.bal_v)}</td></tr>)}
      </tbody>
    </table>
  );
}
