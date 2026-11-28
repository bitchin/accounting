import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { currentRole } from "@/lib/access";
import { companyDir, ensureAttachments, filesDir, safeMime } from "@/lib/attachments";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await currentRole();
  const id = Number((await params).id);
  const pg = await db();
  await ensureAttachments(pg);
  const d = (await pg.query<{ file_name: string; stored: string; mime: string }>("select file_name, stored, mime from attachments where id=$1 and not deleted", [id])).rows[0];
  if (!d) return new Response("Няма такъв файл", { status: 404 });
  const file = path.join(filesDir(await companyDir()), path.basename(d.stored));
  if (!fs.existsSync(file)) return new Response("Файлът липсва", { status: 404 });
  const mime = safeMime(d.mime);
  return new Response(fs.readFileSync(file), {
    headers: { "content-type": mime, "content-disposition": `${mime === "application/octet-stream" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(d.file_name)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" },
  });
}
