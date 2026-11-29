import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCompany, NOW } from "@/lib/queries";
import { salaryCsv, salaryPain001, type Transfer } from "@/lib/bankfiles";
import { requireRole } from "@/lib/access";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await requireRole("accountant");
  const u = new URL(req.url);
  const ids = u.searchParams.getAll("id").map(Number).filter((n) => n > 0);
  const fmt = u.searchParams.get("fmt") === "xml" ? "xml" : "csv";
  if (!ids.length) return new NextResponse("Изберете поне една фактура.", { status: 400 });
  const pg = await db();
  const company = await getCompany();
  const rows = (await pg.query<{ number: string; party: string; iban: string | null; left: number }>(`
    select i.number, p.name party, p.iban,
      (i.net + i.vat - coalesce((select sum(amount) from payments x where x.invoice_id=i.id),0)
        - coalesce((select sum(o.amount) from offsets o where o.in_invoice_id=i.id),0)
        - coalesce((select sum(c.net + c.vat) from invoices c where c.ref_invoice_id=i.id and c.doc_type='credit' and c.annulled_at is null),0))::int left
    from invoices i join parties p on p.id=i.party_id where i.id = any($1::int[]) and i.kind='in' and i.annulled_at is null order by i.due, i.id`, [ids])).rows;
  const list: Transfer[] = rows.filter((r) => r.iban && r.left > 0).map((r) => ({ name: r.party, iban: r.iban!, amount: r.left, reason: `Плащане по ф-ра ${r.number}` }));
  if (!list.length) return new NextResponse("Избраните фактури нямат IBAN на доставчика или са платени.", { status: 400 });
  if (fmt === "xml") {
    if (!company.iban) return new NextResponse("Попълнете IBAN на фирмата в Данни за фирмата.", { status: 400 });
    const body = salaryPain001({ msgId: `SUP${NOW.date.replace(/-/g, "")}${Date.now().toString(36).toUpperCase().slice(-5)}`, date: NOW.date, debtorName: company.name, debtorIban: company.iban, list, purpose: "SUPP" });
    return new NextResponse(body, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="dostavchici-${NOW.date}.xml"` } });
  }
  return new NextResponse(salaryCsv(list), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="dostavchici-${NOW.date}.csv"` } });
}
