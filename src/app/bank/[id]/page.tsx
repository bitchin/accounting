import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight } from "lucide-react";
import { Card, Explain, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import Entries from "@/components/Entries";
import Attachments from "@/components/Attachments";
import { getPayment, listInvoices } from "@/lib/queries";
import { CASH_OTHER, PAY_OTHER } from "@/lib/accounts";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";
import { deletePayment, updatePayment } from "@/lib/edit-actions";
import { rematchPayment } from "@/lib/rematch-actions";
import { Search } from "lucide-react";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function PaymentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string; found?: string; hit?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const p = await getPayment(Number(id));
  if (!p) notFound();
  const fromPayroll = p.counter_account === "46x";
  const invs = p.money_account === "501" && !p.invoice_id ? [] : (await listInvoices(p.direction === "in" ? "out" : "in")).filter((i) => i.status !== "paid" || i.id === p.invoice_id);
  const others = (p.money_account === "501" ? CASH_OTHER : PAY_OTHER).filter((o) => o.dir === "both" || o.dir === p.direction);
  return (
    <>
      <Link href={p.money_account === "501" ? "/cash" : "/bank"} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{p.money_account === "501" ? "Каса" : "Банка"}</Link>
      <Notice err={sp.err ?? (sp.hit === "0" ? sp.found || "Не намерих фактура за това плащане." : undefined)} ok={sp.saved ? "Промените са запазени и осчетоводени отново." : sp.hit === "1" ? `Засякох го наново. ${sp.found ?? ""}` : undefined} />
      <div className="mb-6 flex items-center gap-3">
        <span className={cx("grid h-12 w-12 place-items-center rounded-2xl", p.direction === "in" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>{p.direction === "in" ? <ArrowDownLeft /> : <ArrowUpRight />}</span>
        <div>
          <p className="text-sm text-slate-500">{p.direction === "in" ? "Постъпление" : "Плащане"}{p.invoice_number ? ` по ф-ра ${p.invoice_number}` : ""}</p>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{p.direction === "in" ? "+" : "−"}{money(p.amount)}</h1>
          <p className="text-sm text-slate-500">{p.date}{p.party ? ` · ${p.party}` : ""}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {fromPayroll ? (
            <Card className="p-5 text-sm text-slate-700">{p.description}. Това плащане е създадено от заплатите и не се редактира тук.</Card>
          ) : (
            <>
            {/^50/.test(p.money_account) && <form action={rematchPayment} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="id" value={p.id} />
              <button className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Search size={18} />Намери фактурите</button>
              <span className="text-sm text-slate-500">Търси наново по номерата в описанието, по фирмата и по сумата{p.invoice_id ? " (сегашната връзка се маха)" : ""}.</span>
            </form>}
            <Card className="p-5 md:p-6">
              <form action={updatePayment} className="space-y-4">
                <input type="hidden" name="id" value={p.id} />
                <div><label className="mb-1.5 block text-sm font-medium">Към какво е</label>
                  <select name="link" defaultValue={p.invoice_id ? `inv:${p.invoice_id}` : `acc:${p.counter_account ?? "498"}`} className={input}>
                    {invs.length > 0 && <optgroup label={p.direction === "in" ? "Клиентът плаща фактура" : "Плащате фактура"}>
                      {invs.map((i) => <option key={i.id} value={`inv:${i.id}`}>{i.party} · ф-ра {i.number} · {money(i.net + i.vat)}{i.id !== p.invoice_id && i.paid ? ` (остават ${money(i.net + i.vat - i.paid)})` : ""}</option>)}
                    </optgroup>}
                    <optgroup label="Без фактура">
                      {others.map((o) => <option key={o.account} value={`acc:${o.account}`}>{o.label}</option>)}
                      {!others.some((o) => o.account === p.counter_account) && p.counter_account && <option value={`acc:${p.counter_account}`}>Сметка {p.counter_account}</option>}
                    </optgroup>
                  </select></div>
                <div><label className="mb-1.5 block text-sm font-medium">Описание</label><textarea name="description" defaultValue={p.description} rows={3} className={input + " h-auto py-2 leading-relaxed"} /><p className="mt-1 text-xs text-slate-500">Основанието от банката, както е в извлечението (тук са и номерата на фактурите, ако банката ги дава).</p></div>
                {(p.money_account === "501" ? p.direction === "in" : false) && <div><label className="mb-1.5 block text-sm font-medium">Номер на касовата бележка</label><input name="receipt_no" defaultValue={p.receipt_no ?? ""} className={input} placeholder="фискален бон (по желание)" />{!p.receipt_no && <p className="mt-1 text-xs text-amber-800">Няма записан номер. При плащане в брой обикновено се издава фискален бон (Наредба Н-18).</p>}</div>}
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="mb-1.5 block text-sm font-medium">Сума, EUR</label><input name="amount" defaultValue={(p.amount / 100).toFixed(2)} inputMode="decimal" className={input} /></div>
                  <div><label className="mb-1.5 block text-sm font-medium">Дата</label><DateInput name="date" defaultValue={p.date} className={input} /></div>
                </div>
                <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази промените</button>
              </form>
            </Card>
            </>
          )}
          <Entries entries={p.entries} />
        </div>
        <div className="space-y-4">
          <Attachments entity="payment" id={p.id} back={`/bank/${p.id}`} />
          {(p.money_account === "501" || p.counter_account === "501") && (
            <Link href={`/cash/order/${p.id}`} className="flex h-11 items-center justify-center rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">
              {(p.money_account === "501" ? p.direction === "in" : p.direction === "out") ? "Приходен касов ордер (ПКО)" : "Разходен касов ордер (РКО)"}
            </Link>
          )}
          <ConfirmDelete action={deletePayment} fields={{ id: p.id }} label="Изтрий плащането" warning={p.invoice_id ? "Фактурата отново ще стане неплатена." : "Плащането и записите му ще се изтрият."} />
          <Explain title="Кога да редактирате">Ако сте сбъркали сумата, датата или фактурата. Записите в счетоводството се правят наново автоматично.</Explain>
        </div>
      </div>
    </>
  );
}
