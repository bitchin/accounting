import { db } from "@/lib/db";
import { requireRole } from "@/lib/access";
import { cachedVies, queryVies, saveVies } from "@/lib/vies";

export const dynamic = "force-dynamic";

/** GET /api/vies?vat=DE123456789 или ?party=12 — проверка във VIES (кеш до 7 дни, ?fresh=1 за нова проверка). */
export async function GET(req: Request) {
  await requireRole("viewer");
  const u = new URL(req.url);
  const pg = await db();
  let vat = u.searchParams.get("vat") ?? "";
  const party = Number(u.searchParams.get("party")) || 0;
  if (party) vat = (await pg.query<{ vat_no: string | null }>("select vat_no from parties where id=$1", [party])).rows[0]?.vat_no ?? "";
  if (!vat.trim()) return Response.json({ status: "format", valid: false, message: "Фирмата няма въведен ДДС номер." });
  if (!u.searchParams.get("fresh")) {
    const c = await cachedVies(pg, vat);
    if (c && Date.now() - new Date(c.checked_at).getTime() < 7 * 864e5) return Response.json({ ...c, cached: true });
  }
  const r = await queryVies(vat);
  await saveVies(pg, r);
  return Response.json(r);
}
