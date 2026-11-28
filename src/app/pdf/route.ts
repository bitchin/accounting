import type { NextRequest } from "next/server";
import { renderPdf } from "@/lib/pdf";
import { exportPage } from "@/lib/export-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** /pdf?p=/invoices/5/print&name=Фактура 0000000123 — сваля страницата като PDF файл. */
export function GET(req: NextRequest) {
  return exportPage(req, "pdf", renderPdf);
}
