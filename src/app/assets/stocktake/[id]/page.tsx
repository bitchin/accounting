import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import PrintButton from "@/components/PrintButton";
import { db } from "@/lib/db";
import { ensureAssets } from "@/lib/assets";
import { deleteCount, postCount, saveCount, unpostCount } from "@/lib/asset-count-actions";
import { getCompany } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";
const ST = { found: "Наличен", damaged: "Повреден", missing: "Липсва", scrap: "За бракуване" } as const;

export default async function Stocktake({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string; posted?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const pg = await db();
  await ensureAssets(pg);
  const c = (await pg.query<{ id: number; date: string; commission: string; note: string; posted_at: string | null }>("select id, date::text, commission, note, posted_at::text from asset_counts where id=$1", [id])).rows[0];
  if (!c) notFound();
  const company = await getCompany();
  const lines = (await pg.query<{ asset_id: number; status: keyof typeof ST; note: string; name: string; inventory_no: string; location: string; responsible: string; book: number }>(`
    select l.asset_id, l.status, l.note, a.name, coalesce(a.inventory_no,'') inventory_no, coalesce(a.location,'') location, coalesce(a.responsible,'') responsible,
      (a.cost + coalesce((select sum(amount) from asset_improvements i where i.asset_id=a.id and i.date <= $2),0) - coalesce((select sum(amount) from depr_lines d where d.asset_id=a.id and d.year*12+d.month-1 < extract(year from $2::date)*12+extract(month from $2::date)-1),0))::int book
    from asset_count_lines l join assets a on a.id=l.asset_id where l.count_id=$1 order by a.inventory_no, a.name`, [id, c.date])).rows;
  const off = lines.filter((l) => l.status === "missing" || l.status === "scrap");
  const locked = !!c.posted_at;
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/assets/stocktake" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Инвентаризации</Link>
        <PrintButton />
      </div>
      <div className="print:hidden"><Notice err={sp.err} ok={(sp.saved && "Записано.") || (sp.posted && `Инвентаризацията е приключена. Отписани активи: ${sp.posted}.`)} /></div>
      <form action={saveCount}>
        <input type="hidden" name="id" value={id} />
        <div className="print-sheet rounded-2xl bg-white p-5 ring-1 ring-slate-200 md:p-8">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
            <div><p className="text-xs uppercase tracking-wide text-slate-500">Протокол за инвентаризация на дълготрайни активи</p><h1 className="text-xl font-semibold">{shortDate(c.date)} {c.date.slice(0, 4)}</h1></div>
            <p className="text-right text-sm"><b>{company.name}</b><br />ЕИК {company.eik}</p>
          </div>
          <label className="mb-4 block text-sm">Комисия{locked ? <p className="font-medium">{c.commission || "—"}</p> : <input name="commission" defaultValue={c.commission} className="mt-1 h-10 w-full rounded-lg border-0 px-3 ring-1 ring-slate-200 print:ring-0" />}</label>
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:px-2 [&_td]:py-2 [&_th]:px-2 [&_th]:py-1.5">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th className="font-medium">Инв. №</th><th className="font-medium">Актив</th><th className="text-right font-medium">Балансова ст-ст</th><th className="font-medium">Състояние</th><th className="font-medium">Бележка</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l) => (
                  <tr key={l.asset_id}>
                    <td className="whitespace-nowrap">{l.inventory_no || "—"}</td>
                    <td className="min-w-[10rem]"><Link href={`/assets/${l.asset_id}`} className="font-medium hover:underline">{l.name}</Link><span className="block text-xs text-slate-500">{[l.location, l.responsible].filter(Boolean).join(" · ")}</span></td>
                    <td className="whitespace-nowrap text-right tabular-nums">{money(l.book)}</td>
                    <td>{locked ? ST[l.status] : <>
                      <select name={`s_${l.asset_id}`} defaultValue={l.status} className="h-9 rounded-lg border-0 bg-white px-2 text-sm ring-1 ring-slate-200 print:hidden">{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                      <span className="hidden print:inline">{ST[l.status]}</span></>}</td>
                    <td>{locked ? l.note : <input name={`n_${l.asset_id}`} defaultValue={l.note} className="h-9 w-full min-w-[8rem] rounded-lg border-0 px-2 ring-1 ring-slate-200 print:ring-0" />}</td>
                  </tr>
                ))}
                {lines.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-500">Няма активи в употреба към тази дата.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm">Проверени: {lines.length}. Налични: {lines.filter((l) => l.status === "found").length}. Повредени: {lines.filter((l) => l.status === "damaged").length}. За отписване: {off.length}{off.length ? ` на балансова стойност ${money(off.reduce((s, l) => s + l.book, 0))}` : ""}.</p>
          <label className="mt-3 block text-sm">Заключение{locked ? <p>{c.note || "—"}</p> : <textarea name="note" defaultValue={c.note} rows={2} className="mt-1 w-full rounded-lg border-0 p-2 ring-1 ring-slate-200 print:ring-0" />}</label>
          <div className="mt-10 grid grid-cols-1 gap-6 text-sm sm:grid-cols-3"><p>Председател: ....................</p><p>Членове: ....................</p><p>МОЛ: ....................</p></div>
        </div>
        {!locked && <button className="mt-4 h-11 rounded-xl bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-800 print:hidden">Запази</button>}
      </form>
      <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
        {!locked ? <>
          <form action={postCount}><input type="hidden" name="id" value={id} /><button className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">{off.length ? `Приключи и отпиши ${off.length} актива` : "Приключи инвентаризацията"}</button></form>
          <ConfirmDelete action={deleteCount} fields={{ id }} label="Изтрий" warning="Инвентаризацията ще се изтрие." />
          <p className="w-full text-xs text-slate-500">Първо запазете промените. При приключване липсващите и бракуваните се отписват: натрупаната амортизация се закрива, а остатъкът става разход (Дт 241, Дт 609 / Кт сметката на актива).</p>
        </> : <ConfirmDelete action={unpostCount} fields={{ id }} label="Отмени приключването" warning="Отписаните при тази инвентаризация активи ще се върнат." />}
      </div>
    </>
  );
}
