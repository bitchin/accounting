import { notFound } from "next/navigation";
import Link from "next/link";
import { paymentMethodLabel } from "@/lib/invoice-payment";
import { ArrowLeft } from "lucide-react";
import ConfirmDelete from "@/components/ConfirmDelete";
import Notice from "@/components/Notice";
import Attachments from "@/components/Attachments";
import Entries from "@/components/Entries";
import { Card, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { docEntries } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { FISCAL_GROUPS, fiscalTotals } from "@/lib/fiscal";
import { FISCAL_SELECT, fiscalInvoiceChoices, type FiscalRow } from "@/lib/fiscal-db";
import { deleteFiscalReport } from "@/lib/fiscal-actions";
import FiscalForm from "../FiscalForm";

export const dynamic = "force-dynamic";

export default async function FiscalReport({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const pg = await db();
  const r = (await pg.query<FiscalRow>(`${FISCAL_SELECT} where id=$1`, [Number(id)])).rows[0];
  if (!r) notFound();
  const entries = await docEntries("fiscal", r.id);
  const [y, m] = r.date_to.split("-").map(Number);
  const locked = (await pg.query("select 1 from vat_periods where year=$1 and month=$2", [y, m])).rows.length > 0;
  const a = r.amounts;
  const ym = (d: string, k: number) => { const [yy, mm] = d.split("-").map(Number); const n = yy * 12 + mm - 1 + k; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}-01`; };
  const choices = await fiscalInvoiceChoices(pg, ym(r.date_from, -2), ym(r.date_to, 3));
  const chosen = choices.filter((c) => a.invoiceIds?.includes(c.id));
  // фактурите, платени с карта, са в картовата сума на отчета, но се водят при самите фактури
  const invCard = chosen.filter((c) => c.payment_method === "card").reduce((s, c) => s + c.net + c.vat, 0);
  const t = fiscalTotals({ ...a, card: Math.max(0, a.card - invCard) });
  return (
    <>
      <Link href="/vat/fiscal" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Отчети от касов апарат</Link>
      <PageHeader title={`Касов апарат ${r.device || ""} · ${shortDate(r.date_from)} – ${shortDate(r.date_to)} ${y}`} subtitle={r.first_block ? `Дневни отчети (блокове) ${r.first_block}–${r.last_block}${r.fm ? ` · ФП ${r.fm}` : ""}` : undefined} />
      <Notice err={sp.err} ok={sp.saved && "Отчетът е записан и осчетоводен."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_460px] [&>*]:min-w-0">
        <div className="space-y-4">
          <Card className="p-5">
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div><p className="text-slate-500">Продажби с ДДС</p><p className="text-lg font-semibold tabular-nums">{money(t.total)}</p></div>
              <div><p className="text-slate-500">Основа</p><p className="text-lg font-semibold tabular-nums">{money(t.base)}</p></div>
              <div><p className="text-slate-500">ДДС</p><p className="text-lg font-semibold tabular-nums">{money(t.vat)}</p></div>
            </div>
            <table className="mt-4 w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Група</th><th className="py-1 text-right">Оборот</th><th className="py-1 text-right">ДДС</th><th className="py-1 text-right">Сторно</th><th className="py-1 text-right">Сторно ДДС</th></tr></thead>
              <tbody className="tabular-nums">
                {FISCAL_GROUPS.filter((g) => a.turnover[g.key] || a.sTurnover[g.key]).map((g) => (
                  <tr key={g.key} className="border-t border-slate-100"><td className="py-1.5"><b>{g.label}</b> {g.rate}%</td><td className="text-right">{money(a.turnover[g.key])}</td><td className="text-right">{money(a.vat[g.key])}</td><td className="text-right">{money(a.sTurnover[g.key])}</td><td className="text-right">{money(a.sVat[g.key])}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-sm text-slate-600">В каса: <b>{money(t.cash)}</b>{t.card ? <> · с карта: <b>{money(t.card)}</b></> : null}{invCard ? <> (+ {money(invCard)} с карта по фактури)</> : null}{t.platform ? <> · през платформите: <b>{money(t.platform)}</b></> : null}{a.invoicedBase ? <> · извадени продажби по фактури: {money(a.invoicedBase + a.invoicedVat)}</> : null}. В дневника за продажби за {String(m).padStart(2, "0")}.{y} като документ вид 81.</p>
            {chosen.length > 0 && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-medium">Фактури с касов бон (извадени от оборота; платените в брой или с карта се отбелязват като платени, платените по банка или онлайн се засичат с извлечението)</p>
                <ul className="mt-1 space-y-0.5 tabular-nums">{chosen.map((c) => <li key={c.id}><Link href={`/invoices/${c.id}`} className="text-sky-700 hover:underline">№ {c.number}</Link> · {shortDate(c.date)} · {c.party} · {money(c.net + c.vat)} · {paymentMethodLabel(c.payment_method).toLowerCase()}</li>)}</ul>
              </div>
            )}
          </Card>
          <Entries entries={entries} />
          <Attachments entity="fiscal" id={r.id} back={`/vat/fiscal/${r.id}`} title="Снимка или PDF на отчета" />
        </div>
        <div className="lg:sticky lg:top-8 lg:self-start">
          {locked ? <Card className="p-5"><p className="text-sm text-amber-800">ДДС месецът е приключен, затова отчетът не може да се променя.</p></Card> : (
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Промени отчета</h2><ConfirmDelete small action={deleteFiscalReport} fields={{ id: r.id }} label="Изтрий" warning="Отчетът и счетоводните му записи ще се изтрият." /></div>
              <FiscalForm v={r} invoices={choices} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
