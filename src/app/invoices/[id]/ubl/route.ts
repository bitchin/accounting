import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/access";
import { db } from "@/lib/db";
import { buildEinvoice } from "@/lib/einvoice-db";
import { renderPdf } from "@/lib/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Електронна фактура по EN 16931 (UBL 2.1, Peppol BIS Billing 3.0). ?pdf=1 вгражда и PDF изгледа. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { await requireRole("viewer"); } catch (e) { return new NextResponse((e as Error).message, { status: 403 }); }
  const id = Number((await params).id);
  const pg = await db();
  let pdf: Uint8Array | null = null;
  if (req.nextUrl.searchParams.get("pdf") === "1") {
    const port = req.nextUrl.port || process.env.PORT || "3000";
    try { pdf = await renderPdf(`http://127.0.0.1:${port}`, `/invoices/${id}/print`, req.cookies.getAll().map(({ name, value }) => ({ name, value }))); } catch { pdf = null; }
  }
  try {
    const e = await buildEinvoice(pg, id, { pdf });
    return new NextResponse(e.xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="${e.filename}"`, "cache-control": "no-store" } });
  } catch (err) {
    return new NextResponse((err as Error).message, { status: 404 });
  }
}
