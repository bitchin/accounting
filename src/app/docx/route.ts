import type { NextRequest } from "next/server";
import { renderDocx } from "@/lib/docx";
import { exportPage } from "@/lib/export-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** /docx?p=/employees/1/contract&name=Трудов договор — сваля страницата като Word (.docx) файл. */
export function GET(req: NextRequest) {
  return exportPage(req, "docx", renderDocx);
}
