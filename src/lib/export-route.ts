import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "./access";
import { isLocalPath } from "./security-policy";

// Общата част на /pdf и /docx: проверка на достъпа и адреса, име на файла, грешка на разбираем език.

// латиница за стари програми, които не четат filename* (по Закона за транслитерацията)
const TR: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
const latin = (s: string) => s.replace(/[а-яА-Я]/g, (c) => { const l = TR[c.toLowerCase()] ?? ""; return c === c.toLowerCase() ? l : l.charAt(0).toUpperCase() + l.slice(1); }).replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
const safeName = (s: string, ext: string) => (s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "dokument") + "." + ext;

const KINDS = {
  pdf: { type: "application/pdf", label: "PDF", hint: "Междувременно използвайте „Печат“ и изберете „Запази като PDF“." },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "Word файлът", hint: "Междувременно използвайте „Изтегли PDF“ или „Печат“." },
} as const;

type Render = (origin: string, path: string, cookies: { name: string; value: string }[]) => Promise<Uint8Array | Buffer>;

export async function exportPage(req: NextRequest, kind: keyof typeof KINDS, render: Render) {
  const k = KINDS[kind];
  try { await requireRole("viewer"); } catch (e) { return new NextResponse((e as Error).message, { status: 403 }); }
  const p = req.nextUrl.searchParams.get("p") ?? "";
  if (!isLocalPath(p) || p.startsWith("/pdf") || p.startsWith("/docx") || p.startsWith("/api/")) return new NextResponse("Невалиден адрес.", { status: 400 });
  const name = safeName(req.nextUrl.searchParams.get("name") ?? p.split("?")[0].split("/").filter(Boolean).join("-"), kind);
  // към същия процес: локален адрес и порт, за да не зависим от името в браузъра
  const port = req.nextUrl.port || process.env.PORT || "3000";
  const origin = `http://127.0.0.1:${port}`;
  try {
    const file = await render(origin, p, req.cookies.getAll().map(({ name, value }) => ({ name, value })));
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "content-type": k.type,
        "content-disposition": `attachment; filename="${latin(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    const msg = (e as Error).message;
    console.error(`[${kind}] ${p}: ${msg}`);
    return new NextResponse(`<!doctype html><meta charset="utf-8"><title>${k.label}</title><body style="font-family:system-ui;max-width:560px;margin:60px auto;padding:0 16px;color:#0f172a">
<h1 style="font-size:20px">${k.label} не можа да се създаде</h1><p>${msg.replace(/</g, "&lt;")}</p>
<p>${k.hint}</p><p><a href="${p.replace(/"/g, "")}">Назад към документа</a></p></body>`, { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
