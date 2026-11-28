import { db } from "@/lib/db";
import { requireRole } from "@/lib/access";
import { getCompany } from "@/lib/queries";
import { buildOrders, NAP_BIC, NAP_NAME, remittance } from "@/lib/budget-pay";
import { salaryPain001 } from "@/lib/bankfiles";
import { todayIso } from "@/lib/format";

export const dynamic = "force-dynamic";

/** SEPA pain.001 с нарежданията към НАП (за качване в онлайн банкирането). */
export async function GET(req: Request) {
  await requireRole("viewer");
  const u = new URL(req.url);
  const what = u.searchParams.get("what") ?? "vat", y = Number(u.searchParams.get("y")), m = Number(u.searchParams.get("m")) || 1, n = Number(u.searchParams.get("n")) || 0;
  const [pg, c] = await Promise.all([db(), getCompany()]);
  const { orders } = await buildOrders(pg, what, y, m, n);
  if (!orders.length) return new Response("Няма суми за плащане за избрания период.", { status: 404 });
  if (!c.iban) return new Response("Въведете IBAN на фирмата в „Данни за фирмата“.", { status: 400 });
  const date = todayIso();
  const xml = salaryPain001({
    msgId: `NAP-${what}-${y}${String(m).padStart(2, "0")}-${Date.now().toString(36)}`.slice(0, 35), date, debtorName: c.name, debtorIban: c.iban, purpose: "TAXS", bic: NAP_BIC,
    list: orders.map((o) => ({ name: NAP_NAME, iban: o.iban, amount: o.amount, reason: remittance(o, c.eik) })),
  });
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="nap-${what}-${y}-${String(m).padStart(2, "0")}.xml"` } });
}
