import fs from "node:fs";
import path from "node:path";
import { activeCompanyId, dataDir, db, listCompanies } from "@/lib/db";
import { ensureInbox } from "@/lib/inbox";
import { currentRole } from "@/lib/access";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await currentRole();
  const id = Number((await params).id);
  const pg = await db();
  await ensureInbox(pg);
  const d = (await pg.query<{ file_name: string; stored: string; mime: string }>("select file_name, stored, mime from inbox_docs where id=$1 and not deleted", [id])).rows[0];
  if (!d) return new Response("Няма такъв документ", { status: 404 });
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid)!;
  const file = path.join(c.legacy ? dataDir() : path.join(dataDir(), "companies", cid), "inbox", path.basename(d.stored));
  if (!fs.existsSync(file)) return new Response("Файлът липсва", { status: 404 });
  const safeMime = /^(image\/(png|jpeg|webp|gif|heic)|application\/pdf)$/.test(d.mime) ? d.mime : "application/octet-stream";
  return new Response(fs.readFileSync(file), { headers: { "content-type": safeMime, "content-disposition": `${safeMime === "application/octet-stream" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(d.file_name)}`, "x-content-type-options": "nosniff" } });
}
