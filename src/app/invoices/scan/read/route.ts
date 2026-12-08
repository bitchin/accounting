import { NextResponse } from "next/server";
import { requireRole } from "@/lib/access";
import { scanUpload } from "@/lib/scan";

// Разчитане на една фактура или една страница от PDF. Обикновена заявка (а не действие от формата),
// защото браузърът изпълнява действията една по една, а тук страниците се четат едновременно.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  let by: string;
  try { const who = await requireRole("accountant"); by = who.user.name || who.user.username; }
  catch (e) { return NextResponse.json({ ok: false, code: "denied", message: e instanceof Error ? e.message : "Нямате права." }, { status: 403 }); }
  let fd: FormData;
  try { fd = await req.formData(); } catch { return NextResponse.json({ ok: false, code: "nofile", message: "Файлът не пристигна. Опитайте пак." }, { status: 400 }); }
  const page = Number(fd.get("page")) || 0, pages = Number(fd.get("pages")) || 0;
  const r = await scanUpload(fd.get("file"), by, page && pages ? { page, pages } : undefined, fd.getAll("image"));
  return NextResponse.json(r);
}
