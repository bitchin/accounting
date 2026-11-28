import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCompany, payrollMonth, NOW } from "@/lib/queries";
import { salaryCsv, salaryPain001, type Transfer } from "@/lib/bankfiles";
import { monthName } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const [y, m] = (u.searchParams.get("p") ?? "").split("-").map(Number);
  const fmt = u.searchParams.get("fmt") === "xml" ? "xml" : "csv";
  if (!y || !m) return new NextResponse("Невалиден месец", { status: 400 });
  const pg = await db();
  const [{ lines }, company] = await Promise.all([payrollMonth(y, m), getCompany()]);
  const ibans = new Map((await pg.query<{ id: number; iban: string | null }>("select id, iban from employees")).rows.map((r) => [r.id, r.iban ?? ""]));
  const reason = `Заплата ${monthName(m - 1).toLowerCase()} ${y}`;
  const list: Transfer[] = lines.filter((l) => l.payable > 0 && ibans.get(l.id)).map((l) => ({ name: l.name, iban: ibans.get(l.id)!, amount: l.payable, reason }));
  const p = `${y}-${String(m).padStart(2, "0")}`;
  if (fmt === "xml") {
    if (!company.iban) return new NextResponse("Попълнете IBAN на фирмата в Настройки.", { status: 400 });
    const date = NOW.date > `${p}-01` ? NOW.date : `${p}-28`;
    const body = salaryPain001({ msgId: `SAL${y}${String(m).padStart(2, "0")}${Date.now().toString(36).toUpperCase().slice(-5)}`, date, debtorName: company.name, debtorIban: company.iban, list });
    return new NextResponse(body, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="zaplati-${p}.xml"` } });
  }
  return new NextResponse(salaryCsv(list), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="zaplati-${p}.csv"` } });
}
