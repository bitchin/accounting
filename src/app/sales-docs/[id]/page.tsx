import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Printer } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { listParties } from "@/lib/queries";
import { stockFormProps } from "@/lib/stock-form";
import { DOC_KINDS, docLines, listSalesDocs } from "@/lib/sales-docs";
import { deleteSalesDoc, setSalesDocStatus } from "@/lib/sales-docs-actions";
import DocForm from "../DocForm";

export const dynamic = "force-dynamic";

export default async function SalesDocPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const pg = await db();
  const d = (await listSalesDocs(pg, undefined, Number(id)))[0];
  if (!d) notFound();
  const k = DOC_KINDS[d.kind];
  const [parties, stk, lines] = await Promise.all([listParties(), stockFormProps(), docLines(pg, d.id)]);
  const btn = "inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50";
  return (
    <>
      <Link href={`/sales-docs?kind=${d.kind}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{k.plural}</Link>
      <div className="mb-4 flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{k.label} № {d.number}</h1>{d.invoice_id ? <Badge tone="green">Има фактура</Badge> : <Badge tone="slate">{d.status}</Badge>}</div>
      <Notice err={sp.err} ok={sp.saved && "Записано."} />
      <div className="mb-5 flex flex-wrap gap-2">
        <Link href={`/sales-docs/${d.id}/print`} className={btn}><Printer size={18} />Печат / PDF</Link>
        {d.kind !== "receipt" && !d.invoice_id && <Link href={`/invoices/new?doc=${d.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><FileText size={18} />Направи фактура</Link>}
        {d.invoice_id && <Link href={`/invoices/${d.invoice_id}`} className={btn}>Към фактурата</Link>}
        {!d.invoice_id && k.statuses.filter((s) => s !== d.status).map((s) => (
          <form key={s} action={setSalesDocStatus}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value={s} /><button className={btn}>Отбележи: {s}</button></form>
        ))}
      </div>
      {d.invoice_id ? <Card className="p-5 text-sm text-slate-600">По този документ е издадена фактура, затова той не се променя.</Card> : (
        <DocForm init={{ id: d.id, kind: d.kind, number: d.number, party_id: d.party_id, date: d.date, valid_until: d.valid_until ?? "", status: d.status, note: d.note ?? "",
          lines: lines.map((l) => ({ d: l.description, unit: l.unit, qty: String(l.qty).replace(".", ","), price: (l.price / 100).toFixed(2).replace(".", ","), rate: String(l.vat_rate), disc: l.discount_pct ? String(l.discount_pct).replace(".", ",") : "", item: l.item_id ? String(l.item_id) : "" })) }}
          parties={parties} items={stk.stockItems} prices={k.prices} statuses={k.statuses} validLabel={d.kind === "offer" ? "Валидна до" : d.kind === "proforma" ? "Платете до" : null} />
      )}
      {!d.invoice_id && <div className="mt-6"><ConfirmDelete action={deleteSalesDoc} fields={{ id: d.id }} label="Изтрий документа" warning="Документът ще се изтрие. Счетоводството не се променя." /></div>}
    </>
  );
}
