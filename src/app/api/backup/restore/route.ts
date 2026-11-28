import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/access";
import { restoreCompany } from "@/lib/backup";

export const dynamic = "force-dynamic";
const MAX = 500 * 1024 * 1024;

/** Възстановяване от качен архив (само собственик, с изрично потвърждение). */
export async function POST(req: NextRequest) {
  const back = (q: string) => new NextResponse(null, { status: 303, headers: { Location: `/backup?${q}` } });
  let companyId: string;
  try { ({ companyId } = await requireRole("owner")); } catch (e) { return back(`err=${encodeURIComponent((e as Error).message)}`); }
  const fd = await req.formData();
  const f = fd.get("file");
  if (fd.get("confirm") !== "on") return back(`err=${encodeURIComponent("Потвърдете, че текущите данни ще бъдат заменени.")}`);
  if (!(f instanceof File) || !f.size) return back(`err=${encodeURIComponent("Изберете файл с архив (.tar.gz).")}`);
  if (f.size > MAX) return back(`err=${encodeURIComponent("Файлът е твърде голям.")}`);
  try {
    await restoreCompany(companyId, Buffer.from(await f.arrayBuffer()));
  } catch (e) { return back(`err=${encodeURIComponent((e as Error).message)}`); }
  revalidatePath("/", "layout");
  return back("restored=1");
}
