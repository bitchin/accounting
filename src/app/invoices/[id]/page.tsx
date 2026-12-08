import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Banknote, FileMinus2, FilePlus2, FileText, Lock, Pencil, Printer, FileDown } from "lucide-react";
import { Badge, Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getInvoice } from "@/lib/queries";
import { db } from "@/lib/db";
import { paymentMethodLabel } from "@/lib/invoice-payment";
import { catLabel } from "@/lib/accounts";
import { longDate, money, shortDate } from "@/lib/format";
import { annulInvoice, deleteInvoice, flipInvoiceKind, restoreInvoice } from "@/lib/edit-actions";
import { deductPlatform } from "@/lib/rematch-actions";
import { platformOf } from "@/lib/match-core";
import AnnulForm from "@/components/AnnulForm";
import Entries from "@/components/Entries";
import Attachments from "@/components/Attachments";
import RecurringInvoice from "./RecurringInvoice";
import FxInvoiceCard from "@/components/FxInvoiceCard";
import EinvoiceCard from "@/components/EinvoiceCard";
import { DOC_LABEL, RC_LABEL, VAT_REASONS } from "@/lib/invoice-lines";
import { Go } from "@/components/LinkedText";
import { vatMonthHref } from "@/lib/places";

export const dynamic = "force-dynamic";

const statusUi = { paid: { label: "Платена", tone: "green" as const }, open: { label: "Чака плащане", tone: "amber" as const }, overdue: { label: "Просрочена", tone: "red" as const } };

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string; fx?: string; attached?: string; annul?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const i = await getInvoice(Number(id));
  if (!i) notFound();
  const s = statusUi[i.status];
  const left = i.net + i.vat - i.paid - i.credited;
  const isNote = i.doc_type !== "invoice";
  const docName = DOC_LABEL[i.doc_type];
  const an = i.annulled;
  // чл. 113, ал. 4 ЗДДС: фактурата се издава до 5 дни след данъчното събитие
  // издадена фактура: има ли и касов бон (отбелязана в отчет от касовия апарат)
  const receipt = i.kind === "out" ? (await (await db()).query<{ id: number; device: string }>(
    "select f.id, f.device from payments p join fiscal_reports f on f.id=p.fiscal_id where p.invoice_id=$1 limit 1", [i.id]).catch(() => ({ rows: [] }))).rows[0] : undefined;
  const lateDays = i.tax_date ? Math.round((Date.parse(i.date) - Date.parse(i.tax_date)) / 86400000) : 0;
  const rateText = (r: number, reason: string | null) => (r ? `${r}%` : VAT_REASONS.find((x) => x.key === reason)?.label ?? "0%");
  return (
    <>
      <Link href={`/invoices?tab=${i.kind}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Фактури</Link>
      <Notice err={sp.err} ok={sp.attached ? "Файлът е прикачен." : sp.saved === "annulled" ? `${docName} е анулиран${i.doc_type === "invoice" ? "а" : "о"}. Номерът остава в поредицата.` : sp.saved === "restored" ? `${docName} е възстановен${i.doc_type === "invoice" ? "а" : "о"} и осчетоводен${i.doc_type === "invoice" ? "а" : "о"} отново.` : sp.saved === "recurring" ? "Фактурата ще се издава всеки месец. Новите излизат в „Повтарящи се записи“ и в задачите." : sp.fx ? "Курсовата разлика е осчетоводена." : sp.saved === "sent" ? "Е-фактурата е изпратена по имейл." : sp.saved === "new" ? `${docName} е записан${i.doc_type === "invoice" ? "а" : "о"} и осчетоводен${i.doc_type === "invoice" ? "а" : "о"}.` : sp.saved && "Промените са запазени и осчетоводени отново."} />
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{docName} № {i.number} · {i.kind === "out" ? "издаден" : "получен"} документ{i.ref && <> към <Link href={`/invoices/${i.ref.id}`} className="font-medium text-emerald-700 hover:underline">фактура {i.ref.number}</Link></>}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">{i.party}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">{an ? <Badge tone="red">Анулиран документ</Badge> : isNote ? <Badge tone={i.doc_type === "credit" ? "slate" : "amber"}>{docName}</Badge> : <Badge tone={s.tone}>{s.label}</Badge>}{i.rc_type && <Badge tone="slate">Самоначисляване</Badge>}{i.locked && <Badge tone="slate"><Lock size={12} />ДДС месецът е приключен</Badge>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!an && !isNote && left > 0 && <Link href={`/bank/new?invoice=${i.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Banknote size={18} />{i.kind === "out" ? "Получих плащане" : "Платих"}</Link>}
          {(i.kind === "out" || isNote) && <Link href={`/invoices/${i.id}/print`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Printer size={18} />Печат</Link>}
          {(i.kind === "out" || isNote) && <a href={`/pdf?p=${encodeURIComponent(`/invoices/${i.id}/print`)}&name=${encodeURIComponent(`${docName} ${i.number}`)}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileDown size={18} />Изтегли PDF</a>}
          {(i.kind === "out" || isNote) && <a href={`/docx?p=${encodeURIComponent(`/invoices/${i.id}/print`)}&name=${encodeURIComponent(`${docName} ${i.number}`)}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileText size={18} />Изтегли Word</a>}
          {!an && !isNote && <Link href={`/stock/move?type=${i.kind === "out" ? "sale" : "receipt"}&invoice=${i.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{i.kind === "out" ? "Изпиши от склада" : "Заприходи в склада"}</Link>}
          {!an && i.kind === "out" && <a href="#einvoice" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileText size={18} />Е-фактура</a>}
          {!an && !isNote && i.lines.some((l) => l.category === "advance" && l.net > 0) && <Link href={`/invoices/new?advance=${i.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FilePlus2 size={18} />Окончателна фактура (приспадни аванса)</Link>}
          {i.rc_type && <Link href={`/invoices/${i.id}/protocol`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileText size={18} />Протокол</Link>}
          {!an && !isNote && <Link href={`/invoices/${i.id}/note?type=credit`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FileMinus2 size={18} />{i.kind === "out" ? "Издай кредитно известие" : "Кредитно известие"}</Link>}
          {!an && !isNote && <Link href={`/invoices/${i.id}/note?type=debit`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><FilePlus2 size={18} />Дебитно</Link>}
          {!an && !i.locked && <Link href={`/invoices/${i.id}/edit`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Pencil size={18} />Редактирай</Link>}
          {i.kind === "in" && !i.locked && i.payments.length === 0 && i.notes.length === 0 && <ConfirmDelete action={deleteInvoice} fields={{ id: i.id }} warning="Документът и записите му ще се изтрият." />}
          {i.kind === "out" && !an && !i.locked && <AnnulForm action={annulInvoice} id={i.id} open={sp.annul === "1"} docName={docName} />}
          {!an && !i.locked && !isNote && i.payments.every((p) => p.fiscal_id) && i.notes.length === 0 && <ConfirmDelete action={flipInvoiceKind} fields={{ id: i.id }} icon={<ArrowLeftRight size={18} />} confirm="Да, премести я" label={i.kind === "out" ? "Не е наша: направи я получена" : "Наша е: направи я издадена"} warning={i.kind === "out" ? "Документът ще се премести при получените (покупки): излиза от дневника за продажбите и ДДС-то му става данъчен кредит. Видът на разхода е избран автоматично, проверете го с „Редактирай“." : "Документът ще се премести при издадените (продажби): влиза в дневника за продажбите. Видът на прихода е избран автоматично, проверете го с „Редактирай“."} />}
          {!an && i.kind === "in" && !isNote && left > 0 && platformOf(i.party) && <form action={deductPlatform}><input type="hidden" name="id" value={i.id} /><button className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50" title="Платформата е приспаднала сумата от превода си към вас"><Banknote size={18} />Удържана от платформата</button></form>}
          {an && !i.locked && <ConfirmDelete action={restoreInvoice} fields={{ id: i.id }} confirm="Да, възстанови" label="Възстанови" warning="Документът ще се осчетоводи отново и ще влезе в дневника за продажбите." />}
        </div>
      </div>
      {an && (
        <div className="mb-6 rounded-2xl bg-rose-50 p-4 text-sm text-rose-950 ring-1 ring-rose-100">
          <p className="font-semibold">Анулиран{i.annulled_on ? ` на ${longDate(i.annulled_on)}` : ""}</p>
          <p className="mt-1">Причина: {i.annul_reason || "—"}. Документът не участва в счетоводството, в дневника за продажбите и в справките. Номерът му остава зает.</p>
        </div>
      )}
      {i.kind === "out" && !an && i.locked && (
        <p className="mb-6 text-sm text-slate-600">Месецът е приключен по ДДС, затова документът не може да се анулира. Ако има грешка, издайте кредитно известие към него.</p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card className="grid gap-4 p-5 sm:grid-cols-2">
            <Info label="Вид" value={catLabel(i.kind, i.category)} />
            {i.rc_type && <Info label="Самоначисляване" value={`${RC_LABEL[i.rc_type]} · протокол № ${i.protocol_no ?? "—"}`} />}
            <Info label={i.tax_date ? "Дата на издаване" : "Дата"} value={longDate(i.date)} />
            {i.tax_date && <Info label="Дата на данъчното събитие" value={longDate(i.tax_date)} />}
            <Info label="Падеж" value={longDate(i.due)} />
            <Info label="Начин на плащане" value={paymentMethodLabel(i.payment_method)} />
            {i.kind === "out" && <Info label="Касов бон" value={receipt ? <Link href={`/vat/fiscal/${receipt.id}`} className="text-sky-700 hover:underline">Издаден, в отчета на касов апарат {receipt.device}</Link> : i.no_receipt ? "Не е издаден: плащане по банка" : "Още не е отбелязана в отчет от касовия апарат"} />}
            <Info label="ЕИК / ДДС номер" value={[i.eik, i.vat_no].filter(Boolean).join(" · ") || "—"} />
          </Card>
          {i.kind === "out" && lateDays > 5 && !an && (
            <Explain title="Издадена след срока">Фактурата е издадена {lateDays} дни след данъчното събитие, а законът изисква до 5 дни (чл. 113, ал. 4 ЗДДС). Документът е валиден, но НАП може да наложи глоба. Издавайте фактурите по-скоро след доставката.</Explain>
          )}
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Редове</h2>
            <div className="divide-y divide-slate-100">
              {i.lines.map((l) => (
                <div key={l.pos} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0"><p className="font-medium">{l.description}</p><p className="text-slate-500">{String(l.qty).replace(".", ",")} {l.unit} × {money(l.price)}{l.discount_pct ? ` − ${String(l.discount_pct).replace(".", ",")}%` : ""} · ДДС {rateText(l.vat_rate, l.vat_reason)}</p></div>
                  <span className="shrink-0 font-medium tabular-nums">{money(l.net)}</span>
                </div>
              ))}
            </div>
          </Card>
          {i.notes.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Известия към фактурата</h2>
              <div className="divide-y divide-slate-100">
                {i.notes.map((n) => (
                  <Link key={n.id} href={`/invoices/${n.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-emerald-700">
                    <span className={n.annulled ? "text-slate-400 line-through" : ""}>{n.doc_type === "credit" ? "Кредитно" : "Дебитно"} известие {n.number} · {shortDate(n.date)}</span>{n.annulled && <Badge tone="red">анулирано</Badge>}<span className="font-medium tabular-nums">{money(n.net + n.vat)}</span>
                  </Link>
                ))}
              </div>
            </Card>
          )}
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Плащания</h2>
            {i.payments.length === 0 ? <p className="text-sm text-slate-500">Още няма плащания.</p> : (
              <div className="divide-y divide-slate-100">
                {i.payments.map((p) => (
                  <Link key={p.id} href={`/bank/${p.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-emerald-700">
                    <span>{shortDate(p.date)} · {p.description}</span><span className="font-medium tabular-nums">{money(p.amount)}</span>
                  </Link>
                ))}
              </div>
            )}
          </Card>
          <Entries entries={i.entries} />
        </div>
        <div className="space-y-4">
          <FxInvoiceCard id={i.id} />
          <Attachments entity="invoice" id={i.id} back={`/invoices/${i.id}`} />
          {i.kind === "out" && !isNote && <RecurringInvoice id={i.id} date={i.date} />}
          <Card className="p-5">
            <Row label="Без ДДС" value={money(i.net)} />
            <Row label={i.rc_type ? "ДДС (самоначислен)" : "ДДС"} value={money(i.rc_type ? i.rc_vat : i.vat)} />
            <Row label="Общо за плащане" value={money(i.net + i.vat)} big />
            {!isNote && <>
              <div className="my-3 border-t border-dashed border-slate-200" />
              {i.credited !== 0 && <Row label="Намалено с кредитни известия" value={money(-i.credited)} />}
              <Row label="Платено" value={money(i.paid)} />
              <Row label="Остава" value={money(Math.max(0, left))} />
            </>}
          </Card>
          {i.kind === "out" && !an && <EinvoiceCard id={i.id} />}
          {i.locked && <Explain title="Защо не може да се променя">Месецът е приключен по ДДС и данните вероятно са подадени в НАП. Ако има грешка, първо отворете месеца в раздел <Go href={vatMonthHref(i.date)}>ДДС</Go>, поправете и подайте коригираща декларация.</Explain>}
        </div>
      </div>
    </>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><p className="text-xs text-slate-500">{label}</p><p className="mt-0.5 font-medium">{value}</p></div>;
}
function Row({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return <div className="flex items-baseline justify-between py-1"><span className={big ? "font-medium" : "text-sm text-slate-600"}>{label}</span><span className={big ? "text-xl font-semibold tabular-nums" : "font-medium tabular-nums"}>{value}</span></div>;
}
