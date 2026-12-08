import Link from "next/link";
import { FileText, Image as ImageIcon } from "lucide-react";
import { Badge, Card, PageHeader, cx } from "@/components/ui";
import { db } from "@/lib/db";
import { ENTITIES, ensureAttachments, isEntity } from "@/lib/attachments";
import { ensureInbox } from "@/lib/inbox";
import { currentRole } from "@/lib/access";
import { shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Row = { key: string; id: number; name: string; mime: string; size: number; at: string; by: string | null; href: string;
  state: "pending" | "linked" | "inbox"; what: string; whatHref?: string; source?: string };

const FILTERS = [["all", "Всички"], ["pending", "Незаписани"], ["linked", "Към документ"], ["inbox", "При счетоводителя"]] as const;
const DOC = { invoice: "Фактура", credit: "Кредитно известие", debit: "Дебитно известие", customs: "Митническа декларация" } as Record<string, string>;
const entityHref = (e: string, id: number) => ({ invoice: `/invoices/${id}`, fiscal: `/vat/fiscal/${id}`, asset: `/assets/${id}`, employee: `/employees/${id}`, payment: `/bank/${id}`, entry: `/ledger/entry/${id}` } as Record<string, string>)[e];

/** Всички качени файлове на фирмата на едно място: прикачените към документи, незаписаните от разчитането и пратените на счетоводителя. */
export default async function Files({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  await currentRole();
  const sp = await searchParams;
  const f = FILTERS.some(([k]) => k === sp.f) ? sp.f! : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const pg = await db();
  await ensureAttachments(pg);
  await ensureInbox(pg);
  const att = (await pg.query<{ id: number; entity: string; entity_id: number; file_name: string; mime: string; size: number; at: string; uploaded_by: string | null; draft: { source?: string; pages?: number[]; status?: string } | null; number: string | null; doc_type: string | null; party: string | null; device: string | null }>(
    `select a.id, a.entity, a.entity_id, a.file_name, a.mime, a.size, a.created_at::text at, a.uploaded_by, d.data draft,
       i.number, i.doc_type, p.name party, null::text device
     from attachments a
     left join scan_drafts d on d.file_id=a.id and a.entity_id=0
     left join invoices i on a.entity='invoice' and i.id=a.entity_id
     left join parties p on p.id=i.party_id
     where not a.deleted order by a.id desc limit 2000`)).rows;
  const inbox = (await pg.query<{ id: number; file_name: string; mime: string; size: number; at: string; uploaded_by: string | null; status: string; note: string }>(
    "select id, file_name, mime, size, created_at::text at, uploaded_by, status, note from inbox_docs where not deleted order by id desc limit 1000")).rows;

  const rows: Row[] = [
    ...att.map((a): Row => {
      const base = { key: `a${a.id}`, id: a.id, name: a.file_name, mime: a.mime, size: a.size, at: a.at, by: a.uploaded_by, href: `/attachments/${a.id}` };
      if (a.entity === "invoice" && a.entity_id === 0) {
        const pages = a.draft?.pages?.length ? `, ${a.draft.pages.length > 1 ? `стр. ${a.draft.pages[0]}–${a.draft.pages[a.draft.pages.length - 1]}` : `стр. ${a.draft.pages[0]}`}` : "";
        return { ...base, state: "pending", what: a.draft?.status === "ready" ? "Разчетен, чака запис" : a.draft?.status === "skipped" ? "Без фактура на страницата" : "Неразчетен", whatHref: "/simple", source: a.draft?.source ? `${a.draft.source}${pages}` : undefined };
      }
      const label = a.entity === "invoice" ? `${DOC[a.doc_type ?? "invoice"] ?? "Фактура"} ${a.number ?? a.entity_id}${a.party ? ` · ${a.party}` : ""}` : `${isEntity(a.entity) ? ENTITIES[a.entity] : a.entity} № ${a.entity_id}`;
      return { ...base, state: "linked", what: label, whatHref: entityHref(a.entity, a.entity_id) };
    }),
    ...inbox.map((d): Row => ({ key: `i${d.id}`, id: d.id, name: d.file_name, mime: d.mime, size: d.size, at: d.at, by: d.uploaded_by, href: `/inbox/file/${d.id}`,
      state: "inbox", what: d.status === "pending" ? "Чака преглед от счетоводителя" : d.status === "approved" ? "Приет от счетоводителя" : "Върнат от счетоводителя", whatHref: "/inbox", source: d.note || undefined })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const counts = { all: rows.length, pending: rows.filter((r) => r.state === "pending").length, linked: rows.filter((r) => r.state === "linked").length, inbox: rows.filter((r) => r.state === "inbox").length } as Record<string, number>;
  const shown = rows.filter((r) => (f === "all" || r.state === f) && (!q || `${r.name} ${r.what} ${r.source ?? ""}`.toLowerCase().includes(q)));
  const tone = { pending: "amber", linked: "green", inbox: "slate" } as const;
  const stateLabel = { pending: "Незаписан", linked: "Прикачен", inbox: "При счетоводителя" };

  return (
    <>
      <PageHeader title="Всички файлове" subtitle="Всеки качен документ: към коя фактура или отчет е, кои още не са записани и кои са при счетоводителя." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={`/files?f=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={cx("rounded-lg px-3 py-1.5 text-sm font-medium ring-1", f === k ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{l} <span className="opacity-70">{counts[k]}</span></Link>
        ))}
        <form className="ml-auto flex gap-2" action="/files">
          <input type="hidden" name="f" value={f} />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Търси по име, фирма, номер" className="h-9 w-56 rounded-lg bg-white px-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-400" />
        </form>
      </div>
      {counts.pending > 0 && f !== "linked" && f !== "inbox" && (
        <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">{counts.pending} незаписани документа стоят в <Link href="/simple" className="font-medium underline">„Моят месец“ → Документи за месеца</Link>. Там може да ги прегледате, поправите, запишете или махнете.</p>
      )}
      <Card className="divide-y divide-slate-100">
        {shown.length === 0 && <p className="p-5 text-sm text-slate-500">Няма файлове.</p>}
        {shown.map((r) => (
          <div key={r.key} className="flex flex-wrap items-center gap-3 p-3 md:px-5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">{r.mime.startsWith("image/") ? <ImageIcon size={16} /> : <FileText size={16} />}</span>
            <div className="min-w-0 flex-1 basis-60">
              <a href={r.href} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{r.name}</a>
              <p className="truncate text-xs text-slate-500">{shortDate(r.at.slice(0, 10))} {r.at.slice(11, 16)} · {r.by ?? "—"} · {Math.max(1, Math.round(r.size / 1024))} KB{r.source ? ` · от ${r.source}` : ""}</p>
            </div>
            <span className="min-w-0 basis-56 truncate text-sm">{r.whatHref ? <Link href={r.whatHref} className="text-sky-700 hover:underline">{r.what}</Link> : r.what}</span>
            <Badge tone={tone[r.state]}>{stateLabel[r.state]}</Badge>
          </div>
        ))}
      </Card>
    </>
  );
}
