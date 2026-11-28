import Link from "next/link";
import { AlarmClock, ArrowLeft, Mail } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { debtors, ensureBanking, LEGAL_MARGIN } from "@/lib/banking";
import { chargeInterest, deleteInterest, saveBaseRate } from "@/lib/banking-actions";
import { NOW } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function Debtors({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; charged?: string }> }) {
  const sp = await searchParams;
  const { list, base, rate } = await debtors();
  const pg = await db();
  await ensureBanking(pg);
  const charges = (await pg.query<{ id: number; date: string; amount: number; date_from: string; date_to: string; rate: string; number: string; party: string }>(`
    select c.id, c.date::text, c.amount, c.date_from::text, c.date_to::text, c.rate::text, i.number, p.name party
    from interest_charges c join invoices i on i.id=c.invoice_id join parties p on p.id=i.party_id order by c.date desc, c.id desc limit 50`)).rows;
  const total = list.reduce((s, d) => s + d.total, 0), interest = list.reduce((s, d) => s + d.interest, 0);
  return (
    <>
      <Link href="/bank" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Банка</Link>
      <PageHeader title="Длъжници и лихви" subtitle="Просрочени фактури, законна лихва за забава и покани за плащане" />
      <Notice err={sp.err} ok={(sp.saved && "Записано.") || (sp.charged && "Лихвата е начислена: Дт 411 / Кт 721. Тя се добавя към дълга на клиента.")} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Card className="p-5"><p className="text-sm text-slate-600">Просрочени вземания</p><p className="mt-1 text-2xl font-semibold tabular-nums text-rose-700">{money(total)}</p><p className="text-xs text-slate-500">{list.length} клиенти</p></Card>
        <Card className="p-5"><p className="text-sm text-slate-600">Лихва за забава до днес</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(interest)}</p><p className="text-xs text-slate-500">още неначислена</p></Card>
        <Card className="p-5">
          <p className="text-sm text-slate-600">Законна лихва: {String(rate).replace(".", ",")}% годишно</p>
          <form action={saveBaseRate} className="mt-2 flex items-end gap-2">
            <label className="flex-1 text-xs text-slate-500">Основен лихвен процент, %<input name="base_rate" inputMode="decimal" defaultValue={String(base).replace(".", ",")} className={input + " mt-1 h-10"} /></label>
            <button className="h-10 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
          </form>
          <p className="mt-1 text-xs text-slate-500">+ {LEGAL_MARGIN} пункта (ПМС № 100/2012)</p>
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          {list.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма просрочени фактури. Чудесно!</Card>}
          {list.map((d) => (
            <Card key={d.party.id} className="p-5">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1"><p className="font-semibold">{d.party.name}</p><p className="text-xs text-slate-500">до {d.maxLate} дни закъснение{d.lastReminder ? ` · последна покана ${shortDate(d.lastReminder)} (${d.reminders})` : " · без изпратена покана"}</p></div>
                <p className="text-right"><b className="tabular-nums text-rose-700">{money(d.total)}</b><span className="block text-xs text-slate-500">+ лихва {money(d.interest)}</span></p>
                <Link href={`/debtors/${d.party.id}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Mail size={16} />Покана за плащане</Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead><tr className="text-left text-xs text-slate-500"><th className="py-1.5 font-medium">Фактура</th><th className="font-medium">Падеж</th><th className="text-right font-medium">Остава</th><th className="text-right font-medium">Лихва</th><th /></tr></thead>
                  <tbody className="divide-y divide-slate-100">{d.invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="py-2 pr-3"><Link href={`/invoices/${i.id}`} className="hover:underline">{i.number}</Link></td>
                      <td className="pr-3">{shortDate(i.due)} <Badge tone="red">{i.daysLate} дни</Badge></td>
                      <td className="pr-3 text-right tabular-nums">{money(i.left)}</td>
                      <td className="pr-3 text-right tabular-nums">{money(i.interest)}{i.charged ? <span className="block text-xs text-slate-500">начислени {money(i.charged)}</span> : null}</td>
                      <td className="text-right">{i.interest > 0 && <form action={chargeInterest}><input type="hidden" name="invoice_id" value={i.id} /><input type="hidden" name="date" value={NOW.date} /><button className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50">Начисли</button></form>}</td>
                    </tr>))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
          {charges.length > 0 && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><AlarmClock size={18} />Начислени лихви</h2>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">{charges.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0"><span className="block truncate">{c.party} · ф-ра {c.number}</span><span className="text-xs text-slate-500">{shortDate(c.date_from)} – {shortDate(c.date_to)} · {c.rate.replace(".", ",")}%</span></span><span className="flex items-center gap-1 tabular-nums">{money(c.amount)}<ConfirmDelete small action={deleteInterest} fields={{ id: c.id }} label="Изтрий" warning="Изтриване?" /></span></li>
              ))}</ul>
            </Card>
          )}
        </div>
        <Explain title="Как се смята лихвата">
          Законната лихва е основният лихвен процент плюс 10 пункта годишно и се смята за всеки ден след падежа (база 360 дни). Когато я начислите, тя става приход (сметка 721) и вземане от клиента. Лихвата не се облага с ДДС. Когато клиентът я плати, изберете в „Банка“ → „Друго“ → „Плащане на начислена лихва“. Проверете актуалния основен лихвен процент.
        </Explain>
      </div>
    </>
  );
}
