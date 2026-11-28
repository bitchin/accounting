import { payrollFiles, selfInsuredFile, D1_FILE, D6_FILE } from "@/lib/nap-payroll-files";
import { download } from "@/lib/nap-common";

export const dynamic = "force-dynamic";

/** ?p=2026-11&f=d1|d6|d1c|self — обр. 1, обр. 6, обр. 1 корекция за минал месец, обр. 1 на самоосигуряващите се (windows-1251). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const [y, m] = (u.searchParams.get("p") ?? "").split("-").map(Number);
  if (!y || !m) return new Response("Невалиден месец", { status: 400 });
  try {
    const f = u.searchParams.get("f");
    if (f === "self") return download((await selfInsuredFile(y, m)).d1, D1_FILE);
    if (f === "d1c") return download((await payrollFiles(y, m, { correction: true })).d1, D1_FILE);
    const r = await payrollFiles(y, m);
    return u.searchParams.get("f") === "d6" ? download(r.d6, D6_FILE) : download(r.d1, D1_FILE);
  } catch (e) {
    return new Response(String(e instanceof Error ? e.message : e), { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
