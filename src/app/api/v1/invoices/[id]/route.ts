import type { NextRequest } from "next/server";
import { apiError, json, withApi } from "@/lib/api-http";
import { invoiceJson } from "@/lib/api-invoices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  return withApi(req, "read", async ({ pg }) => {
    const i = Number.isInteger(id) ? await invoiceJson(pg, id) : null;
    return i ? json(i) : apiError(404, "not_found", "Няма такъв документ.");
  });
}
