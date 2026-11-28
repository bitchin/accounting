import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/access";
import { db } from "@/lib/db";
import { inboxGet } from "@/lib/einvoice-db";

export const dynamic = "force-dynamic";

/** Сваля получения XML или вградения в него PDF. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { await requireRole("viewer"); } catch (e) { return new NextResponse((e as Error).message, { status: 403 }); }
  const item = await inboxGet(await db(), Number((await params).id)).catch(() => null);
  if (!item) return new NextResponse("Няма такъв файл", { status: 404 });
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
  if (req.nextUrl.searchParams.get("pdf") === "1") {
    if (!item.parsed.pdf) return new NextResponse("Във файла няма PDF", { status: 404 });
    return new NextResponse(new Uint8Array(Buffer.from(item.parsed.pdf.base64, "base64")), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${safe(item.parsed.pdf.filename)}"` } });
  }
  return new NextResponse(item.xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="${safe(item.filename || `efaktura-${item.number ?? item.id}.xml`)}"` } });
}
