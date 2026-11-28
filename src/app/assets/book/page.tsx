import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { db } from "@/lib/db";
import { getCompany, listAssets, NOW } from "@/lib/queries";
import { assetCat } from "@/lib/assets";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";
const d = (s: string) => `${shortDate(s)} ${s.slice(0, 4)}`;

export default async function InventoryBook({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const y = Number((await searchParams).y) || NOW.year;
  const end = `${y}-12-31`;
  const pg = await db();
  const [all, company] = await Promise.all([listAssets(), getCompany()]);
  const deprTo = new Map((await pg.query<{ asset_id: number; a: number }>("select asset_id, sum(amount)::int a from depr_lines where year<=$1 group by asset_id", [y])).rows.map((r) => [r.asset_id, r.a]));
  const list = all.filter((a) => a.acquired_on <= end && (!a.disposed_on || a.disposed_on >= `${y}-01-01`)).sort((a, b) => (a.inventory_no || "~").localeCompare(b.inventory_no || "~", "bg") || a.acquired_on.localeCompare(b.acquired_on));
  const rows = list.map((a) => {
    const cost = a.cost + a.improvements.filter((i) => i.date <= end).reduce((s, i) => s + i.amount, 0);
    const gone = !!a.disposed_on && a.disposed_on <= end;
    const depr = deprTo.get(a.id) ?? 0;
    return { a, cost, depr, book: gone ? 0 : cost - depr, gone };
  });
  const T = (k: "cost" | "depr" | "book") => rows.filter((r) => !r.gone).reduce((s, r) => s + r[k], 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/assets" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Дълготрайни активи</Link>
        <div className="flex items-center gap-2">
          {[NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/assets/book?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}
          <PrintButton word={false} />
        </div>
      </div>
      <div className="print-sheet rounded-2xl bg-white p-5 ring-1 ring-slate-200 md:p-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Инвентарна книга на дълготрайните активи</p><h1 className="text-xl font-semibold">към 31.12.{y}</h1></div>
          <p className="text-right text-sm"><b>{company.name}</b><br />ЕИК {company.eik}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-xs tabular-nums md:text-sm [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5">
            <thead><tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="font-medium">Инв. №</th><th className="font-medium">Наименование</th><th className="font-medium">Сметка</th><th className="font-medium">В употреба от</th>
              <th className="text-right font-medium">Стойност</th><th className="text-right font-medium">Амортизация</th><th className="text-right font-medium">Балансова ст-ст</th>
              <th className="font-medium">Местоположение</th><th className="font-medium">МОЛ</th><th className="font-medium">Отписан</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ a, cost, depr, book, gone }) => (
                <tr key={a.id} className={gone ? "text-slate-400" : ""}>
                  <td>{a.inventory_no || "—"}</td><td className="max-w-[16rem] truncate whitespace-normal"><Link href={`/assets/${a.id}`} className="hover:underline print:no-underline">{a.name}</Link><span className="block text-[11px] text-slate-500">{assetCat(a.category).label}</span></td>
                  <td>{a.account}</td><td>{d(a.acquired_on)}</td><td className="text-right">{money(cost)}</td><td className="text-right">{money(depr)}</td><td className="text-right font-medium">{money(book)}</td>
                  <td>{a.location || "—"}</td><td>{a.responsible || "—"}</td><td>{a.disposed_on && a.disposed_on <= end ? `${d(a.disposed_on)}${a.dispose_reason ? `, ${a.dispose_reason}` : ""}` : ""}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={10} className="py-6 text-center text-slate-500">Няма активи за тази година.</td></tr>}
            </tbody>
            <tfoot><tr className="border-t border-slate-300 font-semibold"><td colSpan={4}>Общо в употреба</td><td className="text-right">{money(T("cost"))}</td><td className="text-right">{money(T("depr"))}</td><td className="text-right">{money(T("book"))}</td><td colSpan={3} /></tr></tfoot>
          </table>
        </div>
        <div className="mt-10 grid grid-cols-2 gap-8 text-sm"><p>Съставил: ..............................</p><p>Управител: ..............................<br /><span className="text-slate-500">{company.manager}</span></p></div>
      </div>
    </>
  );
}
