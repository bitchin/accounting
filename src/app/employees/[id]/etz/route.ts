import { requireRole } from "@/lib/access";
import { getCompany, getEmployee } from "@/lib/queries";
import { buildEtz } from "@/lib/etz";

export const dynamic = "force-dynamic";

export async function GET() {
  return new Response("Използвайте формата за изготвяне на ЕТЗ в картона на служителя.", { status: 405 });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireRole("accountant");
  const e = await getEmployee(Number((await params).id));
  if (!e) return new Response("Няма такъв служител.", { status: 404 });
  const company = await getCompany();
  const f = await req.formData();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  try {
    const xml = buildEtz({ eik: company.eik, egn: e.egn, first: s("first"), middle: s("middle"), last: s("last"), contractDate: s("contract_date"), contractType: s("contract_type"), startDate: s("start_date"), salary: Math.round(Number(s("salary").replace(",", ".")) * 100), nkpd: s("nkpd"), kid: s("kid"), ekatte: s("ekatte"), hoursCode: s("hours_code"), hours: Number(s("hours")), leave: Number(s("leave")) });
    return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="ETZ-draft.xml"`, "cache-control": "no-store" } });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Невалидни данни.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
}
