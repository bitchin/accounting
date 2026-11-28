import { NextResponse } from "next/server";
import { dbFor, listCompanies } from "@/lib/db";
import { hasUsers } from "@/lib/auth";
import { logError } from "@/lib/errlog";
import { backupStatus } from "@/lib/backup";

/** Състояние на нощния архив за монитора: ok (до 26 часа), stale (по-стар), failed (някоя фирма не успя), off (изключен). */
function backupState() {
  if (process.env.BACKUP_DISABLED === "1") return "off";
  const st = backupStatus();
  if (!st) return "pending";
  if (st.failed.length) return "failed";
  return Date.now() - new Date(st.at).getTime() < 26 * 3600_000 ? "ok" : "stale";
}

export const dynamic = "force-dynamic";

/**
 * Проверка за хостинга и за външен монитор: 200, когато всички бази на фирмите се отварят.
 * Не иска вход и не показва подробности навън (те отиват в дневника на грешките).
 */
export async function GET() {
  try {
    for (const c of listCompanies()) await (await dbFor(c.id)).query("select 1");
    return NextResponse.json({ ok: true, setup: !hasUsers(), backup: backupState(), time: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    logError("health", e);
    return NextResponse.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
