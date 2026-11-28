import { NextResponse } from "next/server";
import { getCompany, getInvoice } from "@/lib/queries";
import { ublXml, type UblParty } from "@/lib/ubl";

export const dynamic = "force-dynamic";

/** Електронна фактура по EN 16931 (UBL 2.1, Peppol BIS Billing 3.0). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [i, c] = await Promise.all([getInvoice(id), getCompany()]);
  if (!i) return new NextResponse("Няма такава фактура", { status: 404 });
  if (i.annulled) return new NextResponse("Документът е анулиран", { status: 410 });
  const me: UblParty = { name: c.name, eik: c.eik, vatNo: c.vat_registered ? c.vat_no || (c.eik ? `BG${c.eik}` : null) : null, country: "BG", address: c.address, email: c.email || null };
  const other: UblParty = { name: i.party, eik: i.eik, vatNo: i.vat_no, country: i.country || "BG" };
  const out = i.kind === "out";
  const xml = ublXml({
    number: i.number, date: i.date, due: i.due, taxDate: i.tax_date, docType: (i.doc_type ?? "invoice") as "invoice" | "credit" | "debit",
    ref: i.ref ? { number: i.ref.number, date: i.ref.date } : null,
    seller: out ? me : other, buyer: out ? other : me,
    lines: i.lines.map((l) => ({ ...l })),
    iban: out ? c.iban : null, bank: out ? c.bank : null,
    sellerVatRegistered: out ? c.vat_registered : !!i.vat_no || i.vat > 0,
  });
  return new NextResponse(xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="einvoice-${i.number}.xml"` } });
}
