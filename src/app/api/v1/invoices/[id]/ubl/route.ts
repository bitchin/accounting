import { NextResponse, type NextRequest } from "next/server";
import { withApi } from "@/lib/api-http";
import { ApiError } from "@/lib/api-invoices";
import { buildEinvoice } from "@/lib/einvoice-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Издадената фактура като е-фактура (UBL 2.1, EN 16931). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  return withApi(req, "read", async ({ pg }) => {
    let e;
    try { e = await buildEinvoice(pg, id); } catch (err) { throw new ApiError(404, "not_found", (err as Error).message); }
    return new NextResponse(e.xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="${e.filename}"`, "x-einvoice-errors": String(e.issues.filter((i) => i.level === "error").length) } });
  });
}
