import Link from "next/link";
import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { ensureAssets } from "@/lib/assets";
import { createCount } from "@/lib/asset-count-actions";
import { NOW } from "@/lib/queries";
import { input } from "@/lib/styles";
import { shortDate } from "@/lib/format";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Stocktakes({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  await ensureAssets(pg);
  const counts = (await pg.query<{ id: number; date: string; commission: string; posted_at: string | null; n: number; missing: number }>(`
    select c.id, c.date::text, c.commission, c.posted_at::text, count(l.asset_id)::int n, count(l.asset_id) filter (where l.status in ('missing','scrap'))::int missing
    from asset_counts c left join asset_count_lines l on l.count_id=c.id group by c.id order by c.date desc, c.id desc`)).rows;
  return (
    <>
      <Link href="/assets" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Дълготрайни активи</Link>
      <PageHeader title="Инвентаризация на активите" subtitle="Проверка на място дали активите са налице и в какво състояние са" />
      <Notice err={sp.err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {counts.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма инвентаризации.</p>}
          {counts.map((c) => (
            <Link key={c.id} href={`/assets/stocktake/${c.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50/70 md:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><ClipboardCheck size={18} /></span>
              <div className="min-w-0 flex-1"><p className="font-medium">Инвентаризация от {shortDate(c.date)} {c.date.slice(0, 4)}</p><p className="truncate text-sm text-slate-500">{c.n} актива{c.missing ? ` · ${c.missing} за отписване` : ""}{c.commission ? ` · ${c.commission}` : ""}</p></div>
              {c.posted_at ? <Badge tone="green">Приключена</Badge> : <Badge tone="amber">В процес</Badge>}
            </Link>
          ))}
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Нова инвентаризация</h2>
            <form action={createCount} className="mt-3 space-y-3">
              <label className="block text-sm">Дата<DateInput name="date" required defaultValue={NOW.date} className={input + " mt-1"} /></label>
              <label className="block text-sm">Комисия<input name="commission" placeholder="Председател и членове" className={input + " mt-1"} /></label>
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Започни</button>
            </form>
          </Card>
          <Explain title="Кога се прави">
            По Закона за счетоводството активите се инвентаризират поне веднъж на две години, а също при смяна на материално отговорното лице или при кражба. Отбележете за всеки актив дали е намерен. Липсващите и бракуваните се отписват с един бутон.
          </Explain>
        </div>
      </div>
    </>
  );
}
