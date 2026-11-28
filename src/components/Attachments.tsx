import { FileText, Image as ImageIcon, Paperclip } from "lucide-react";
import { Card } from "@/components/ui";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { hasRole } from "@/lib/access";
import { listAttachments, type Entity } from "@/lib/attachments";
import { deleteAttachment, uploadAttachment } from "@/lib/attachment-actions";
import { shortDate } from "@/lib/format";

/** Прикачени файлове към документ: списък, качване (и от камерата на телефона), изтриване. */
export default async function Attachments({ entity, id, back, title = "Прикачени файлове" }: { entity: Entity; id: number; back: string; title?: string }) {
  const pg = await db();
  const [files, canEdit] = await Promise.all([listAttachments(pg, entity, id), hasRole("accountant")]);
  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Paperclip size={18} />{title}{files.length > 0 && <span className="text-sm font-normal text-slate-500">({files.length})</span>}</h2>
      {files.length === 0 ? <p className="mt-2 text-sm text-slate-500">Няма прикачени файлове. Добавете сканиран документ, снимка или PDF.</p> : (
        <ul className="mt-2 divide-y divide-slate-100">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-2 text-sm">
              {f.mime.startsWith("image/") ? <ImageIcon size={16} className="shrink-0 text-slate-400" /> : <FileText size={16} className="shrink-0 text-slate-400" />}
              <a href={`/attachments/${f.id}`} target="_blank" className="min-w-0 flex-1 truncate font-medium text-emerald-700 hover:underline">{f.file_name}</a>
              <span className="shrink-0 text-xs text-slate-500">{shortDate(f.created_at.slice(0, 10))} · {Math.max(1, Math.ceil(f.size / 1024))} KB</span>
              {canEdit && <ConfirmDelete small action={deleteAttachment} fields={{ id: f.id, back }} label="Махни файла" warning="Да махна ли файла?" />}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form action={uploadAttachment} className="mt-3 space-y-2">
          <input type="hidden" name="entity" value={entity} /><input type="hidden" name="entity_id" value={id} /><input type="hidden" name="back" value={back} />
          <input type="file" name="file" multiple required accept="image/*,application/pdf,.xml,.xlsx,.docx,.csv,.txt" aria-label="Файл за прикачване"
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:font-semibold file:text-emerald-700" />
          <button className="h-10 w-full rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Прикачи</button>
        </form>
      )}
    </Card>
  );
}
