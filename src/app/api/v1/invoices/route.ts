import type { NextRequest } from "next/server";
import { json, readJson, withApi } from "@/lib/api-http";
import { ApiError, createFromInput, invoiceJson, listJson, parseInput, receiveEinvoice } from "@/lib/api-invoices";
import { xmlFromPdf } from "@/lib/einvoice-read";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Списък с фактури. */
export async function GET(req: NextRequest) {
  return withApi(req, "read", async ({ pg }) => json(await listJson(pg, req.nextUrl.searchParams)));
}

/** Нова фактура: JSON, или е-фактура като XML (UBL/CII) или PDF с вграден XML. */
export async function POST(req: NextRequest) {
  return withApi(req, "write", async (c) => {
    const ct = (req.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("xml") || ct.includes("pdf")) {
      const xml = ct.includes("pdf") ? xmlFromPdf(c.body) : c.body.toString("utf8");
      if (!xml) throw new ApiError(422, "no_einvoice", "В PDF файла няма вградена е-фактура.");
      const q = req.nextUrl.searchParams;
      let r;
      try { r = await receiveEinvoice(c.pg, xml, q.get("filename"), c.source, q.get("import") === "1", q.get("category") ?? undefined); }
      catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(422, "bad_einvoice", (e as Error).message); }
      if (r.kind === "inbox") return json({ result: "received", inbox_id: r.inboxId, duplicate: r.duplicate, message: "Е-фактурата е в „Получени е-фактури“ и чака преглед в програмата.", links: { web: `/einvoices/in/${r.inboxId}` } }, r.duplicate ? 200 : 202);
      return json({ result: r.kind === "out" ? "issued" : "purchase", ...(r.kind === "in" ? { inbox_id: r.inboxId } : {}), invoice: await invoiceJson(c.pg, r.invoiceId) }, r.existing ? 200 : 201);
    }
    const input = parseInput(readJson(c));
    const r = await c.pg.transaction((t) => createFromInput(t, input, c.source));
    return json(await invoiceJson(c.pg, r.id), r.existing ? 200 : 201, r.existing ? { "x-existing": "external_id" } : { location: `/api/v1/invoices/${r.id}` });
  });
}
