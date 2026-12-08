import { NextResponse } from "next/server";
import { requireRole } from "@/lib/access";
import { keepUpload, scanUpload } from "@/lib/scan";

// Разчитане на една фактура или една страница от PDF. Обикновена заявка (а не действие от формата),
// защото браузърът изпълнява действията една по една, а тук страниците се четат едновременно.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Картината на сканирана страница: разчита се вместо PDF-а. */
async function mainImage(x: FormDataEntryValue | null) {
  return x instanceof File && x.size && x.size < 8 * 1024 * 1024 && x.type === "image/jpeg" ? { bytes: Buffer.from(await x.arrayBuffer()), mime: x.type } : undefined;
}

export async function POST(req: Request) {
  let by: string;
  try { const who = await requireRole("accountant"); by = who.user.name || who.user.username; }
  catch (e) { return NextResponse.json({ ok: false, code: "denied", message: e instanceof Error ? e.message : "Нямате права." }, { status: 403 }); }
  let fd: FormData;
  try { fd = await req.formData(); } catch { return NextResponse.json({ ok: false, code: "nofile", message: "Файлът не пристигна. Опитайте пак." }, { status: 400 }); }
  // ръчно попълване (разчитането не е успяло): само се пази файлът
  if (fd.get("manual") === "1") return NextResponse.json(await keepUpload(fd.get("file"), by, fd.get("kind") === "out" ? "out" : "in"));
  const page = Number(fd.get("page")) || 0, pages = Number(fd.get("pages")) || 0;
  // увеличени части на страницата (до 4 изображения), за по-точно четене на ситните цифри
  const extras: { bytes: Buffer; mime: string }[] = [];
  for (const x of fd.getAll("img").slice(0, 4)) if (x instanceof File && x.size && x.size < 5 * 1024 * 1024 && x.type === "image/jpeg") extras.push({ bytes: Buffer.from(await x.arrayBuffer()), mime: x.type });
  const r = await scanUpload(fd.get("file"), by, page && pages ? { page, pages } : undefined, extras, await mainImage(fd.get("main")));
  return NextResponse.json(r);
}
