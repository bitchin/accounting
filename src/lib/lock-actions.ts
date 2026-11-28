"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hasRole, requireRole } from "./access";
import { audit, db, lockedUntil } from "./db";
import { safeLocalPath } from "./security-policy";

const back = (url: string, q: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}${q}`);
const safe = (u: string) => safeLocalPath(u, "/settings");

/** Заключва периода до дата (включително): записи с дата до нея не може да се добавят, променят или трият. */
export async function lockPeriod(fd: FormData) {
  await requireRole("accountant");
  const url = safe(String(fd.get("back") ?? "/settings"));
  const d = String(fd.get("locked_until") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) back(url, `err=${encodeURIComponent("Изберете дата.")}`);
  const pg = await db();
  const prev = await lockedUntil(pg);
  if (prev && d < prev && !(await hasRole("owner"))) back(url, `err=${encodeURIComponent("Само собственикът може да премести заключването назад (отключване).")}`);
  await pg.query("update settings set locked_until=$1 where id=1", [d]);
  await audit(pg, "lock", "period", null, { locked_until: d, previous: prev });
  revalidatePath("/", "layout");
  back(url, "locked=1");
}

/** Отключване (само собственик). */
export async function unlockPeriod(fd: FormData) {
  await requireRole("owner");
  const url = safe(String(fd.get("back") ?? "/settings"));
  const pg = await db();
  const prev = await lockedUntil(pg);
  await pg.query("update settings set locked_until=null where id=1");
  await audit(pg, "unlock", "period", null, { previous: prev });
  revalidatePath("/", "layout");
  back(url, "unlocked=1");
}
