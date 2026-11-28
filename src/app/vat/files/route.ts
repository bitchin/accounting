import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { buildVatFiles } from "@/lib/nap-vat-build";
import { cp1251, download, zipStore } from "@/lib/nap-common";

export const dynamic = "force-dynamic";

const NAMES = { deklar: "DEKLAR.TXT", prodagbi: "PRODAGBI.TXT", pokupki: "POKUPKI.TXT", vies: "VIES.TXT" } as const;
const text = (s: string, status: number) => new Response(s, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Файлове за НАП: ?y=2026&m=11&f=deklar|prodagbi|pokupki|vies|zip (zip = трите файла заедно, плюс VIES ако има ВОД). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const y = Number(u.searchParams.get("y")), m = Number(u.searchParams.get("m")), f = u.searchParams.get("f") ?? "zip";
  if (!y || !m || m < 1 || m > 12) return text("Невалиден период", 400);
  const { v, files, issues } = await buildVatFiles(await db(), y, m, NOW.date, u.searchParams.get("egn"));
  const broken = issues.find((i) => i.level === "error" && files[(Object.keys(NAMES) as (keyof typeof NAMES)[]).find((k) => NAMES[k] === i.file)!] === undefined);
  if (broken) return text(`${broken.file}: ${broken.msg}`, 500);
  if (f === "zip") {
    const list = (Object.keys(NAMES) as (keyof typeof NAMES)[]).filter((k) => files[k] !== undefined).map((k) => ({ name: NAMES[k], data: cp1251(files[k]!) }));
    return download(zipStore(list), `DDS-${y}${String(m).padStart(2, "0")}.zip`, "application/zip");
  }
  if (!(f in NAMES)) return text("Непознат файл", 400);
  if (f === "vies" && !v.vies.length) return text("Няма вътреобщностни доставки за месеца, VIES декларация не се подава.", 404);
  return download(files[f as keyof typeof NAMES] ?? "", NAMES[f as keyof typeof NAMES]);
}
