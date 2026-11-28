import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, FileDown, Undo2 } from "lucide-react";
import { Badge, Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import FileCheck from "@/components/FileCheck";
import ConfirmDelete from "@/components/ConfirmDelete";
import DateInput from "@/components/DateInput";
import { db } from "@/lib/db";
import { inboxGet } from "@/lib/einvoice-db";
import { deleteInboxItem, importInboxItem, rejectInboxItem, reopenInboxItem } from "@/lib/einvoice-actions";
import { EXPENSE_CATS } from "@/lib/accounts";
import { longDate } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

const DOC: Record<string, string> = { invoice: "Фактура", credit: "Кредитно известие", debit: "Дебитно известие" };
const CAT: Record<string, string> = { S: "", Z: "0%", E: "освободена", AE: "обратно начисляване", K: "ВОД в ЕС", G: "износ", O: "извън ДДС" };

export default async function InboxItem({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; dup?: string; saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const pg = await db();
  let item: Awaited<ReturnType<typeof inboxGet>>;
  try { item = await inboxGet(pg, Number(id)); } catch (e) { return <Notice err={(e as Error).message} />; }
  if (!item) notFound();
  const p = item.parsed, r = item.review;
  const m = (c: number) => `${(c / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${p.currency === "EUR" ? "€" : p.currency}`;
  const blocking = r.issues.some((i) => i.level === "error" && i.file === "Проверка");
  const formatIssues = r.issues.filter((i) => i.file !== "Проверка"), ourIssues = r.issues.filter((i) => i.file === "Проверка");
  return (
    <>
      <Link href="/einvoices?tab=in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Получени е-фактури</Link>
      <Notice err={sp.err} ok={sp.dup ? "Този файл вече е бил качен. Показваме записа от първия път." : sp.saved && "Запазено."} />
      <div className="mb-6">
        <p className="text-sm text-slate-500">{DOC[p.docType]} № {p.number || "—"} · {p.format}{item.filename ? ` · ${item.filename}` : ""} · получена {item.received_at} ({item.source})</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">{p.seller.name}</h1>
        <div className="mt-2 flex flex-wrap gap-2">
          {item.status === "new" && <Badge tone="amber">Чака преглед</Badge>}
          {item.status === "imported" && <Badge tone="green">Записана като покупка</Badge>}
          {item.status === "rejected" && <Badge tone="slate">Отказана{item.note ? `: ${item.note}` : ""}</Badge>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="grid gap-4 p-5 sm:grid-cols-2">
            <Info label="Доставчик" value={[p.seller.name, p.seller.vatNo || (p.seller.eik ? `ЕИК ${p.seller.eik}` : ""), p.seller.country].filter(Boolean).join(" · ")} />
            <Info label="Купувач" value={[p.buyer.name, p.buyer.vatNo || (p.buyer.eik ? `ЕИК ${p.buyer.eik}` : "")].filter(Boolean).join(" · ")} />
            <Info label="Дата" value={/^\d{4}-\d{2}-\d{2}$/.test(p.date) ? longDate(p.date) : p.date || "—"} />
            <Info label="Падеж" value={/^\d{4}-\d{2}-\d{2}$/.test(p.due) ? longDate(p.due) : "—"} />
            {p.taxDate && p.taxDate !== p.date && <Info label="Дата на доставка" value={longDate(p.taxDate)} />}
            {p.ref && <Info label="Към фактура" value={p.ref} />}
            {p.iban && <Info label="Сметка за плащане" value={p.iban} />}
            {p.note && <Info label="Бележка" value={p.note} />}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Редове</h2>
            <div className="divide-y divide-slate-100">
              {p.lines.map((l, k) => (
                <div key={k} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0"><p className="font-medium">{l.description}</p><p className="text-slate-500">{String(l.qty).replace(".", ",")} {l.unit} × {m(l.price)} · ДДС {l.vat_cat === "S" ? `${l.vat_rate}%` : CAT[l.vat_cat] ?? l.vat_cat}</p></div>
                  <span className="shrink-0 font-medium tabular-nums">{m(l.net)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
              <Row label="Без ДДС" value={m(p.net)} /><Row label="ДДС" value={m(p.vat)} /><Row label="Общо" value={m(p.total)} big />
              {p.vatEur != null && <Row label="ДДС в евро" value={`${(p.vatEur / 100).toFixed(2).replace(".", ",")} €`} />}
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold">Проверка на файла</h2>
            <FileCheck issues={formatIssues} what="файла" detail="задължителни полета, суми, ДДС по ставки и номера по EN 16931" errText="файлът не отговаря изцяло на стандарта. Може да го запишете, но проверете сумите или поискайте нов файл от доставчика." />
          </Card>
        </div>
        <div className="space-y-4">
          {ourIssues.length > 0 && <Card className="p-5"><h2 className="font-semibold">Преди запис</h2><FileCheck issues={ourIssues} what="данните" errText="фактурата не може да се запише така." /></Card>}
          {item.status === "new" && (
            <Card className="p-5">
              <form action={importInboxItem} className="space-y-4">
                <input type="hidden" name="id" value={item.id} />
                <label className="block text-sm font-medium">За какво е разходът
                  <select name="category" defaultValue="other" className={input + " mt-1.5"}>{EXPENSE_CATS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
                </label>
                {r.foreign && p.vat === 0 && (
                  <label className="block text-sm font-medium">Доставчик от ЕС без ДДС
                    <select name="rc_type" defaultValue="auto" className={input + " mt-1.5"}>
                      <option value="auto">Според файла ({p.lines.some((l) => l.vat_cat === "K") ? "стоки, ВОП" : "услуги"})</option>
                      <option value="services">Услуги, протокол по чл. 117 (самоначисляване)</option>
                      <option value="vop">Стоки (ВОП), протокол по чл. 117</option>
                      <option value="none">Без самоначисляване</option>
                    </select>
                  </label>
                )}
                {r.locked && <label className="block text-sm font-medium">Дата за запис (в отворен месец)<div className="mt-1.5"><DateInput name="date" defaultValue={p.date} /></div></label>}
                <button disabled={blocking} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><Check size={18} />Запиши като покупка</button>
              </form>
              <form action={rejectInboxItem} className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <input type="hidden" name="id" value={item.id} />
                <input name="reason" placeholder="Защо не я приемате (по желание)" className={input} />
                <button className="h-11 w-full rounded-xl text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Откажи</button>
              </form>
            </Card>
          )}
          {item.status === "imported" && item.invoice_id && <Link href={`/invoices/${item.invoice_id}`} className="flex h-12 items-center justify-center rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Отвори покупката</Link>}
          {item.status === "rejected" && <form action={reopenInboxItem}><input type="hidden" name="id" value={item.id} /><button className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Undo2 size={16} />Върни за преглед</button></form>}
          <div className="flex flex-wrap gap-2">
            <a href={`/einvoices/in/${item.id}/file`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileDown size={18} />XML</a>
            {p.pdf && <a href={`/einvoices/in/${item.id}/file?pdf=1`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileDown size={18} />PDF от доставчика</a>}
            {item.status !== "imported" && <ConfirmDelete action={deleteInboxItem} fields={{ id: item.id }} warning="Файлът ще се изтрие от получените." />}
          </div>
          <Explain title="Какво става при запис">
            Доставчикът се добавя сам, ако е нов. Фактурата се осчетоводява като покупка и влиза в дневника за покупките за месеца на датата си. Ако доставчикът е от ЕС и не е начислил ДДС, програмата съставя протокол по чл. 117 и самоначислява ДДС. После можете да я редактирате или изтриете като всяка друга покупка.
          </Explain>
        </div>
      </div>
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p><p className="mt-0.5 break-words font-medium">{value}</p></div>;
}
function Row({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return <div className={`flex justify-between gap-3 ${big ? "text-base font-semibold" : "text-slate-600"}`}><span>{label}</span><span className="tabular-nums">{value}</span></div>;
}
