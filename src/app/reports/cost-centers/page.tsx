import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import ExcelLink from "@/components/ExcelLink";
import PeriodFilter from "@/components/PeriodFilter";
import { db } from "@/lib/db";
import { listCostCenters, profitByCostCenter } from "@/lib/costcenters";
import { deleteCostCenter, saveCostCenter } from "@/lib/report-actions";
import { NOW } from "@/lib/queries";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function CostCenters({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const from = sp.from || `${NOW.year}-01-01`, to = sp.to || NOW.date;
  const pg = await db();
  const [list, groups] = await Promise.all([listCostCenters(pg), profitByCostCenter(pg, from, to)]);
  return (
    <>
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Справки</Link>
      <PageHeader title="Обекти и проекти" subtitle="Печалба по обект, проект, магазин или направление" action={<div className="flex gap-2"><ExcelLink r="costcenters" params={{ from, to }} /><PrintButton word={false} /></div>} />
      <Notice err={sp.err} ok={sp.saved && "Записано."} />
      <PeriodFilter from={from} to={to} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-4">
          {groups.map((g) => (
            <Card key={g.id ?? "none"} className="p-5">
              <details>
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
                  <span className="font-semibold">{g.label}</span>
                  <span className="flex gap-4 text-sm tabular-nums"><span className="text-emerald-700">+{money(g.income)}</span><span>−{money(g.expense)}</span><b className={cx(g.profit < 0 && "text-rose-700")}>{money(g.profit)}</b></span>
                </summary>
                <table className="mt-3 w-full text-sm"><tbody className="divide-y divide-slate-100">
                  {g.accounts.map((a) => <tr key={a.account}><td className="py-1.5">{a.account} {a.name}</td><td className="text-right tabular-nums">{money(a.amount)}</td></tr>)}
                </tbody></table>
                {!g.accounts.length && <p className="mt-2 text-sm text-slate-500">Няма движения за периода.</p>}
              </details>
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Списък с обекти</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {list.map((c) => (
                <li key={c.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2"><span className={cx(!c.active && "text-slate-400")}>{c.code} · {c.name}{c.active ? "" : " (неактивен)"}</span><span className="text-xs text-emerald-700">Редакция</span></summary>
                    <form action={saveCostCenter} className="mt-2 grid grid-cols-2 gap-2">
                      <input type="hidden" name="id" value={c.id} />
                      <input name="code" defaultValue={c.code} className={input + " h-10"} />
                      <input name="name" defaultValue={c.name} className={input + " h-10"} />
                      <select name="active" defaultValue={c.active ? "on" : "off"} className={input + " h-10"}><option value="on">Активен</option><option value="off">Неактивен</option></select>
                      <button className="h-10 rounded-xl bg-slate-900 text-sm font-semibold text-white">Запази</button>
                    </form>
                    <div className="mt-2"><ConfirmDelete small action={deleteCostCenter} fields={{ id: c.id }} label="Изтрий" warning="Изтриване?" /></div>
                  </details>
                </li>
              ))}
            </ul>
            <form action={saveCostCenter} className="mt-3 grid grid-cols-[90px_1fr] gap-2">
              <input name="code" placeholder="Код" required className={input + " h-10"} />
              <input name="name" placeholder="Име, напр. Магазин Център" required className={input + " h-10"} />
              <button className="col-span-2 h-10 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Добави обект</button>
            </form>
          </Card>
          <Explain title="Как работи">Изберете обект при въвеждане на фактура или ръчен запис. Тук виждате приходите, разходите и печалбата на всеки обект. Заплатите и амортизациите без обект остават в „Без обект“.</Explain>
        </div>
      </div>
    </>
  );
}
