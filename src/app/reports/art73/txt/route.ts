import { NextResponse } from "next/server";
import { art73, art73Txt } from "@/lib/fin-reports";
import { getCompany, NOW } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const y = Number(new URL(req.url).searchParams.get("y")) || NOW.year - 1;
  const [rows, c] = await Promise.all([art73(y), getCompany()]);
  return new NextResponse(art73Txt(c.eik, y, rows), { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="chl73-${y}.txt"` } });
}
