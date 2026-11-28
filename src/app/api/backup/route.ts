import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/access";
import { dumpCompany, readBackup } from "@/lib/backup";
import { encrypt } from "@/lib/crypto-box";
import { audit, dbFor } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Сваляне: текущите данни на активната фирма, или запазен архив (?file=...). */
export async function GET(req: NextRequest) {
  let companyId: string;
  try { ({ companyId } = await requireRole("accountant")); } catch (e) { return new NextResponse((e as Error).message, { status: 403 }); }
  const file = req.nextUrl.searchParams.get("file");
  const data = file ? readBackup(companyId, file) : encrypt(await dumpCompany(companyId));
  if (!data) return new NextResponse("Няма такъв архив.", { status: 404 });
  const name = file ?? `${companyId}-${new Date().toISOString().slice(0, 10)}.tar.gz`;
  await audit(await dbFor(companyId), "download", "backup", null, { file: name });
  return new NextResponse(new Uint8Array(data), { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
