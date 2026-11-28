import { db } from "@/lib/db";
import { napCodes } from "@/lib/nap-codes";
import { vatMonthQ } from "@/lib/vat";
import { NOW } from "@/lib/queries";
import { deklarTxt, pokupkiTxt, prodagbiTxt, viesTxt, type VatCompany } from "@/lib/nap-vat-files";
import { cp1251, download, zipStore } from "@/lib/nap-common";

export const dynamic = "force-dynamic";

/** Файлове за НАП: ?y=2026&m=11&f=deklar|prodagbi|pokupki|vies|zip (zip = трите файла заедно, плюс VIES ако има ВОД). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const y = Number(u.searchParams.get("y")), m = Number(u.searchParams.get("m")), f = u.searchParams.get("f") ?? "zip";
  if (!y || !m || m < 1 || m > 12) return new Response("Невалиден период", { status: 400 });
  const pg = await db();
  const v = await vatMonthQ(pg, y, m, NOW.date);
  const c = (await pg.query<VatCompany>("select vat_no, eik, name, address, manager, accountant from settings where id=1")).rows[0];
  const rcSvc = new Set((await pg.query<{ id: number }>("select id from invoices where rc_type='services' and date between $1 and $2",
    [`${y}-${String(m).padStart(2, "0")}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)])).rows.map((r) => r.id));
  const nc = await napCodes(pg);
  const sub = { egn: u.searchParams.get("egn") || nc.manager_egn, name: c.manager, city: nc.city, postcode: nc.postcode, address: c.address, role: "R" as const };
  try {
    const files: Record<string, () => string> = {
      deklar: () => deklarTxt(v, c), prodagbi: () => prodagbiTxt(v, c, rcSvc), pokupki: () => pokupkiTxt(v, c), vies: () => viesTxt(v, c, sub),
    };
    const names: Record<string, string> = { deklar: "DEKLAR.TXT", prodagbi: "PRODAGBI.TXT", pokupki: "POKUPKI.TXT", vies: "VIES.TXT" };
    if (f === "zip") {
      const list = ["deklar", "prodagbi", "pokupki", ...(v.vies.length ? ["vies"] : [])].map((k) => ({ name: names[k], data: cp1251(files[k]()) }));
      return download(zipStore(list), `DDS-${y}${String(m).padStart(2, "0")}.zip`, "application/zip");
    }
    if (!files[f]) return new Response("Непознат файл", { status: 400 });
    if (f === "vies" && !v.vies.length) return new Response("Няма вътреобщностни доставки за месеца, VIES декларация не се подава.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    return download(files[f](), names[f]);
  } catch (e) {
    return new Response(String(e instanceof Error ? e.message : e), { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
