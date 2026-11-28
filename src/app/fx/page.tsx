import Link from "next/link";
import { Download, RefreshCw } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { CURRENCIES, ccyName, fmtRate, latestRates } from "@/lib/fx";
import { deleteRate, fetchRatesAction, saveRate } from "@/lib/fx-actions";
import { shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Fx({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; fetched?: string; ccy?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const latest = await latestRates(pg);
  const ccy = sp.ccy && /^[A-Z]{3}$/.test(sp.ccy) ? sp.ccy : "";
  const rows = (await pg.query<{ date: string; ccy: string; rate: string; source: string }>(
    `select date::text, ccy, rate::text, source from fx_rates ${ccy ? "where ccy=$1" : ""} order by date desc, ccy limit 200`, ccy ? [ccy] : [])).rows;
  const main = CURRENCIES.filter(([c]) => c !== "EUR");
  return (
    <>
      <PageHeader title="Валутни курсове" subtitle="Официалните курсове на ЕЦБ и БНБ за фактури и плащания във валута"
        action={<div className="flex flex-wrap gap-2">
          <form action={fetchRatesAction}><button className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><RefreshCw size={16} />Изтегли курсовете</button></form>
          <form action={fetchRatesAction}><input type="hidden" name="history" value="1" /><button className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Последните 90 дни</button></form>
          <Link href="/fx/revalue" className="inline-flex h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Преоценка</Link>
        </div>} />
      <Notice err={sp.err} ok={(sp.fetched && `Изтеглени ${sp.fetched} курса от ЕЦБ.`) || (sp.saved && "Курсът е записан.")} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold">Последни курсове</h2>
            {Object.keys(latest).length === 0 ? <p className="mt-2 text-sm text-slate-600">Още няма курсове. Натиснете „Изтегли курсовете“ или въведете курс ръчно.</p> : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {main.filter(([c]) => latest[c]).map(([c, n]) => (
                  <Link key={c} href={`/fx?ccy=${c}`} className="rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50">
                    <p className="text-xs text-slate-500">{n}</p>
                    <p className="font-semibold tabular-nums">1 € = {fmtRate(latest[c].rate)} {c}</p>
                    <p className="text-xs text-slate-500">към {shortDate(latest[c].date)}</p>
                  </Link>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{ccy ? `${ccyName(ccy)} (${ccy})` : "Всички курсове"}</h2>{ccy && <Link href="/fx" className="text-sm font-medium text-emerald-700">Всички валути</Link>}</div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 font-medium">Дата</th><th className="font-medium">Валута</th><th className="text-right font-medium">За 1 €</th><th className="text-right font-medium">1 единица в €</th><th className="font-medium">Източник</th><th /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.date + r.ccy}>
                      <td className="py-2 pr-3">{r.date.split("-").reverse().join(".")}</td><td className="pr-3">{r.ccy}</td>
                      <td className="pr-3 text-right tabular-nums">{fmtRate(Number(r.rate))}</td><td className="pr-3 text-right tabular-nums">{fmtRate(1 / Number(r.rate))}</td>
                      <td className="pr-3 text-slate-500">{r.source}</td>
                      <td className="text-right"><ConfirmDelete small action={deleteRate} fields={{ date: r.date, ccy: r.ccy }} label="Изтрий" warning="Изтриване?" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p className="py-3 text-sm text-slate-500">Няма записи.</p>}
            </div>
          </Card>
        </div>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Въведи или поправи курс</h2>
            <form action={saveRate} className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-sm">Дата<DateInput name="date" defaultValue={NOW.date} required className={input + " mt-1"} /></label>
              <label className="text-sm">Валута<select name="ccy" defaultValue={ccy || "USD"} className={input + " mt-1"}>{main.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}</select></label>
              <label className="col-span-2 text-sm">Колко единици валута за 1 €<input name="rate" inputMode="decimal" required placeholder="напр. 1,0832" className={input + " mt-1"} /></label>
              <button className="col-span-2 h-11 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Запиши</button>
            </form>
          </Card>
          <Explain title="Кой курс се ползва">
            От 2026 г. официалните курсове в България са референтните курсове на Европейската централна банка, които БНБ публикува всеки работен ден. За фактура се ползва курсът от датата на документа, а за почивни дни курсът от предходния работен ден. Ръчно въведен курс не се презаписва при изтегляне.
          </Explain>
        </div>
      </div>
    </>
  );
}
