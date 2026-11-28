import { pril9Csv, pril9Rows, pril9XmlDraft } from "@/lib/noi-pril9";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("id")) || undefined;
  const d = await pril9Rows(id);
  if (u.searchParams.get("f") === "xml")
    return new Response(pril9XmlDraft(d), { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="prilojenie9-chernova.xml"` } });
  return new Response(pril9Csv(d), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="prilojenie9.csv"` } });
}
