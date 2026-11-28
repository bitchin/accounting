"use server";
import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { ensureInbox } from "./inbox";
import { companyDir, ensureAttachments, isEntity, MAX_ATTACHMENT, saveAttachment } from "./attachments";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
/** Връщане само към вътрешна страница. */
const safeBack = (v: FormDataEntryValue | null) => { const s = str(v); return s.startsWith("/") && !s.startsWith("//") ? s : "/"; };
const withQ = (url: string, q: string) => {
  const [base, hash] = url.split("#");
  return `${base}${base.includes("?") ? "&" : "?"}${q}${hash ? `#${hash}` : ""}`;
};

export async function uploadAttachment(fd: FormData) {
  const r = await requireRole("accountant");
  const entity = str(fd.get("entity")), id = Number(fd.get("entity_id")), back = safeBack(fd.get("back"));
  if (!isEntity(entity) || !id) redirect(withQ(back, "err=" + encodeURIComponent("Невалиден документ.")));
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) redirect(withQ(back, "err=" + encodeURIComponent("Изберете файл или снимка.")));
  const big = files.find((f) => f.size > MAX_ATTACHMENT);
  if (big) redirect(withQ(back, "err=" + encodeURIComponent(`„${big.name}“ е по-голям от 15 MB.`)));
  const pg = await db();
  for (const f of files) await saveAttachment(pg, entity, id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) }, r.user.name || r.user.username);
  await audit(pg, "attach", entity, id, { files: files.map((f) => f.name) });
  revalidatePath(back.split("?")[0]);
  redirect(withQ(back, "attached=" + files.length));
}

export async function deleteAttachment(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAttachments(pg);
  const id = Number(fd.get("id")), back = safeBack(fd.get("back"));
  const a = (await pg.query<{ entity: string; entity_id: number; file_name: string }>("update attachments set deleted=true where id=$1 returning entity, entity_id, file_name", [id])).rows[0];
  if (a) await audit(pg, "detach", a.entity, a.entity_id, { file: a.file_name });
  revalidatePath(back.split("?")[0]);
  redirect(back);
}

/** От „Документи за счетоводителя“: прикача качения файл към фактура по номер и го маркира като приет. */
export async function attachInboxToInvoice(fd: FormData) {
  const r = await requireRole("accountant");
  const pg = await db();
  await ensureInbox(pg);
  const docId = Number(fd.get("id")), number = str(fd.get("number")).replace(/\s/g, "");
  const err = (m: string): never => redirect(`/inbox?err=${encodeURIComponent(m)}`);
  if (!number) err("Въведете номер на фактурата.");
  const d = (await pg.query<{ file_name: string; stored: string; mime: string }>("select file_name, stored, mime from inbox_docs where id=$1 and not deleted", [docId])).rows[0];
  if (!d) err("Документът не е намерен.");
  const inv = (await pg.query<{ id: number; number: string; party: string }>(
    "select i.id, i.number, p.name party from invoices i join parties p on p.id=i.party_id where ltrim(i.number,'0')=ltrim($1,'0') order by i.date desc", [number])).rows;
  if (!inv.length) err(`Няма фактура с № ${number}. Първо я въведете или я разпознайте от снимката.`);
  if (inv.length > 1 && !fd.get("invoice_id")) err(`Има ${inv.length} фактури с № ${number} (${inv.map((i) => i.party).join(", ")}). Отворете нужната и прикачете файла от нея.`);
  const target = inv.find((i) => i.id === Number(fd.get("invoice_id"))) ?? inv[0];
  const cdir = await companyDir();
  const src = path.join(cdir, "inbox", path.basename(d.stored));
  if (!fs.existsSync(src)) err("Файлът липсва на диска.");
  await saveAttachment(pg, "invoice", target.id, { name: d.file_name, type: d.mime, bytes: fs.readFileSync(src) }, r.user.name || r.user.username, cdir);
  await pg.query("update inbox_docs set status='approved', comment=$2, reviewed_by=$3, reviewed_at=now() where id=$1", [docId, `Прикачен към фактура № ${target.number}`, r.user.name || r.user.username]);
  await audit(pg, "attach", "invoice", target.id, { from_inbox: docId });
  revalidatePath("/inbox");
  redirect(`/invoices/${target.id}?attached=1`);
}
