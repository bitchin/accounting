import { CheckCircle2, FileText, Inbox as InboxIcon, Paperclip, Upload, XCircle } from "lucide-react";
import { attachInboxToInvoice } from "@/lib/attachment-actions";
import Link from "next/link";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { listInbox } from "@/lib/inbox";
import { hasRole } from "@/lib/access";
import { deleteInbox, reviewInbox, uploadInbox } from "@/lib/firm-actions";
import { shortDate } from "@/lib/format";
import { input } from "@/lib/styles";
import ReceiptCapture from "./ReceiptCapture";

export const dynamic = "force-dynamic";
const st = { pending: ["Чака преглед", "amber"], approved: ["Приет", "green"], rejected: ["Върнат", "red"] } as const;

export default async function Inbox({ searchParams }: { searchParams: Promise<{ err?: string; up?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const [docs, isAcc] = await Promise.all([listInbox(pg), hasRole("accountant")]);
  return (
    <>
      <PageHeader title="Документи за счетоводителя" subtitle="Качете фактури, бележки и договори. Счетоводителят ги преглежда и осчетоводява." />
      <Notice err={sp.err} ok={sp.up && `Качени файлове: ${sp.up}. Счетоводителят ще ги прегледа.`} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {docs.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма качени документи.</p>}
          {docs.map((d) => (
            <div key={d.id} className="p-4 md:px-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><FileText size={18} /></span>
                <div className="min-w-0 flex-1">
                  <a href={`/inbox/file/${d.id}`} target="_blank" className="block truncate font-medium hover:underline">{d.file_name}</a>
                  <p className="truncate text-xs text-slate-500">{shortDate(d.created_at.slice(0, 10))} · {d.uploaded_by ?? "—"} · {Math.ceil(d.size / 1024)} KB{d.note ? ` · ${d.note}` : ""}</p>
                </div>
                <Badge tone={st[d.status][1]}>{st[d.status][0]}</Badge>
              </div>
              {d.comment && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700">{d.reviewed_by ? `${d.reviewed_by}: ` : ""}{d.comment}</p>}
              {isAcc && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {d.status === "pending" && <>
                    <Link href="/invoices/scan" className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Разпознай фактура</Link>
                    <form action={reviewInbox}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value="approved" /><button className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"><CheckCircle2 size={14} />Приеми</button></form>
                    <details className="w-full sm:w-auto">
                      <summary className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200"><Paperclip size={14} />Прикачи към фактура</summary>
                      <form action={attachInboxToInvoice} className="mt-2 flex gap-2"><input type="hidden" name="id" value={d.id} /><input name="number" required inputMode="numeric" placeholder="№ на фактурата" aria-label="Номер на фактурата" className={input + " h-10"} /><button className="h-10 shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white">Прикачи</button></form>
                    </details>
                    <details className="w-full sm:w-auto">
                      <summary className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200"><XCircle size={14} />Върни</summary>
                      <form action={reviewInbox} className="mt-2 flex gap-2"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value="rejected" /><input name="comment" required placeholder="Какво липсва?" className={input + " h-10"} /><button className="h-10 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white">Върни</button></form>
                    </details>
                  </>}
                  {d.status !== "pending" && <form action={reviewInbox}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value="pending" /><button className="text-xs font-medium text-slate-500 hover:underline">Върни за преглед</button></form>}
                  <ConfirmDelete small action={deleteInbox} fields={{ id: d.id }} label="Изтрий" warning="Изтриване?" />
                </div>
              )}
            </div>
          ))}
        </Card>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <ReceiptCapture />
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Upload size={18} />Качи документ</h2>
            <form action={uploadInbox} className="mt-3 space-y-3">
              <input type="file" name="file" multiple required accept="image/*,application/pdf,.xml,.csv,.xlsx,.docx" capture="environment" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:font-semibold file:text-emerald-700" />
              <input name="note" placeholder="Бележка (по желание)" className={input} />
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Качи</button>
            </form>
            <p className="mt-2 text-xs text-slate-500">От телефона можете директно да снимате касова бележка или фактура.</p>
          </Card>
          <Explain title="Как работи">
            <InboxIcon size={14} className="mr-1 inline" />Всеки документ чака преглед. Счетоводителят го приема и осчетоводява или го връща с бележка какво липсва.
          </Explain>
        </div>
      </div>
    </>
  );
}
