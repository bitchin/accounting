import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import Notice from "@/components/Notice";
import { listParties } from "@/lib/queries";
import { stockFormProps } from "@/lib/stock-form";
import { DOC_KINDS, KIND_ORDER, type DocKind } from "@/lib/sales-docs";
import { addDaysIso, todayIso } from "@/lib/format";
import DocForm from "../DocForm";

export const dynamic = "force-dynamic";

export default async function NewSalesDoc({ searchParams }: { searchParams: Promise<{ kind?: string; err?: string }> }) {
  const sp = await searchParams;
  const kind: DocKind = KIND_ORDER.includes(sp.kind as DocKind) ? (sp.kind as DocKind) : "offer";
  const k = DOC_KINDS[kind];
  const [parties, stk] = await Promise.all([listParties(), stockFormProps()]);
  return (
    <>
      <Link href={`/sales-docs?kind=${kind}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{k.plural}</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">Нова {k.label.toLowerCase()}</h1>
      <Notice err={sp.err} />
      <DocForm init={{ kind, number: "", party_id: parties[0]?.id ?? null, date: todayIso(), valid_until: kind === "offer" ? addDaysIso(todayIso(), 30) : "", status: k.statuses[0], note: "", lines: [] }}
        parties={parties} items={stk.stockItems} prices={k.prices} statuses={k.statuses} validLabel={kind === "offer" ? "Валидна до" : kind === "proforma" ? "Платете до" : null} />
    </>
  );
}
