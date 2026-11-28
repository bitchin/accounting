import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/access";
import { renderPdf } from "@/lib/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// латиница за стари програми, които не четат filename* (по Закона за транслитерацията)
const TR: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
const latin = (s: string) => s.replace(/[а-яА-Я]/g, (c) => { const l = TR[c.toLowerCase()] ?? ""; return c === c.toLowerCase() ? l : l.charAt(0).toUpperCase() + l.slice(1); }).replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
const safeName = (s: string) => (s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "dokument") + ".pdf";

/** /pdf?p=/invoices/5/print&name=Фактура 0000000123 — сваля страницата като PDF файл. */
export async function GET(req: NextRequest) {
  try { await requireRole("viewer"); } catch (e) { return new NextResponse((e as Error).message, { status: 403 }); }
  const p = req.nextUrl.searchParams.get("p") ?? "";
  if (!p.startsWith("/") || p.startsWith("//") || p.startsWith("/pdf") || p.startsWith("/api/")) return new NextResponse("Невалиден адрес.", { status: 400 });
  const name = safeName(req.nextUrl.searchParams.get("name") ?? p.split("?")[0].split("/").filter(Boolean).join("-"));
  // към същия процес: локален адрес и порт, за да не зависим от името в браузъра
  const port = req.nextUrl.port || process.env.PORT || "3000";
  const origin = `http://127.0.0.1:${port}`;
  try {
    const pdf = await renderPdf(origin, p, req.cookies.getAll().map(({ name, value }) => ({ name, value })));
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${latin(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    const msg = (e as Error).message;
    return new NextResponse(`<!doctype html><meta charset="utf-8"><title>PDF</title><body style="font-family:system-ui;max-width:560px;margin:60px auto;padding:0 16px;color:#0f172a">
<h1 style="font-size:20px">PDF не можа да се създаде</h1><p>${msg.replace(/</g, "&lt;")}</p>
<p>Междувременно използвайте „Печат“ и изберете „Запази като PDF“.</p><p><a href="${p.replace(/"/g, "")}">Назад към документа</a></p></body>`, { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
