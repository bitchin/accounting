import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { DOC_KINDS, KIND_ORDER, listSalesDocs, type DocKind } from "@/lib/sales-docs";
import { money, shortDate } from "@/lib/format";
import { cx } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SalesDocs({ searchParams }: { searchParams: Promise<{ kind?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const kind: DocKind = KIND_ORDER.includes(sp.kind as DocKind) ? (sp.kind as DocKind) : "offer";
  const list = await listSalesDocs(await db(), kind);
  const k = DOC_KINDS[kind];
  return (
    <>
      <PageHeader title="Оферти, поръчки и разписки" subtitle="Документите преди и около фактурата. Не влизат в счетоводството и в ДДС." action={<ButtonLink href={`/sales-docs/new?kind=${kind}`}><FilePlus2 size={18} />Нова {k.label.toLowerCase()}</ButtonLink>} />
      <Notice ok={sp.deleted && "Документът е изтрит."} />
      <div className="mb-4 flex flex-wrap gap-2">
        {KIND_ORDER.map((x) => <Link key={x} href={`/sales-docs?kind=${x}`} className={cx("rounded-xl px-4 py-2 text-sm font-medium ring-1", x === kind ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{DOC_KINDS[x].plural}</Link>)}
      </div>
      <p className="mb-4 text-sm text-slate-600">{k.hint}</p>
      {list.length === 0 ? <Card className="p-5 text-sm text-slate-600">Още няма. Натиснете „Нова“.</Card> : (
        <Card className="divide-y divide-slate-100">
          {list.map((d) => (
            <Link key={d.id} href={`/sales-docs/${d.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50 md:px-5">
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{d.party}</p><p className="truncate text-sm text-slate-500">№ {d.number} · {shortDate(d.date)} {d.date.slice(0, 4)}</p></div>
              <div className="flex items-center gap-2">{d.invoice_id ? <Badge tone="green">Има фактура</Badge> : <Badge tone="slate">{d.status}</Badge>}{k.prices && <b className="tabular-nums">{money(d.net + d.vat)}</b>}</div>
            </Link>
          ))}
        </Card>
      )}
    </>
  );
}
