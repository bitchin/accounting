import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildSaft } from "@/lib/saft";

export const dynamic = "force-dynamic";

/** Изтегляне на SAF-T файл за период: /reports/saft?from=2026-11-01&to=2026-11-30 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const from = u.searchParams.get("from") ?? "", to = u.searchParams.get("to") ?? "";
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!ok(from) || !ok(to) || from > to) return new NextResponse("Невалиден период", { status: 400 });
  const { xml } = await buildSaft(await db(), { from, to });
  return new NextResponse(xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="SAFT_${from.slice(0, 7)}${to.slice(0, 7) !== from.slice(0, 7) ? `_${to.slice(0, 7)}` : ""}.xml"` } });
}
