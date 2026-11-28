import type { NextRequest } from "next/server";
import { json, readJson, withApi } from "@/lib/api-http";
import { ApiError, annulViaApi, invoiceJson } from "@/lib/api-invoices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Анулира издаден документ. Тяло: {"reason": "..."} */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  return withApi(req, "write", async (c) => {
    const b = readJson(c) as { reason?: unknown } | null;
    const reason = typeof b?.reason === "string" ? b.reason.trim().slice(0, 300) : "";
    if (!reason) throw new ApiError(422, "validation", "Посочете причина за анулирането (reason).", "reason");
    await c.pg.transaction((t) => annulViaApi(t, id, reason, c.source));
    return json(await invoiceJson(c.pg, id));
  });
}
