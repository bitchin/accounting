import path from "node:path";
import { NextResponse } from "next/server";
import { atLeast } from "@/lib/auth";
import { currentRole } from "@/lib/access";
import { activeCompanyId, audit, dataDir, db, listCompanies } from "@/lib/db";
import { saveInboxFile } from "@/lib/inbox";

export const dynamic = "force-dynamic";
const MAX = 10 * 1024 * 1024;

/** Качване на снимка от опашката в телефона (когато връзката се появи). Отговаря с JSON. */
export async function POST(req: Request) {
  let r;
  try { r = await currentRole(); } catch { return NextResponse.json({ error: "Не сте влезли." }, { status: 401 }); }
  if (!atLeast(r.role, "viewer")) return NextResponse.json({ error: "Нямате права." }, { status: 403 });
  const fd = await req.formData().catch(() => null);
  const f = fd?.get("file");
  if (!(f instanceof File) || !f.size) return NextResponse.json({ error: "Няма файл." }, { status: 400 });
  if (f.size > MAX) return NextResponse.json({ error: "Файлът е по-голям от 10 MB." }, { status: 413 });
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid)!;
  const pg = await db();
  const id = await saveInboxFile(pg, c.legacy ? dataDir() : path.join(dataDir(), "companies", cid), { name: f.name || "belezhka.jpg", type: f.type, bytes: Buffer.from(await f.arrayBuffer()) },
    String(fd?.get("note") ?? ""), r.user.name || r.user.username);
  await audit(pg, "upload", "inbox", id, { offline: true });
  return NextResponse.json({ ok: true, id });
}
