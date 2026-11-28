"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { createInvoice, db, duplicateNumber, nextDocNumber } from "./db";
import { parseUbl } from "./ubl";
import type { LineIn, RcType } from "./invoice-lines";

const back = (err: string): never => redirect(`/invoices/import-ubl?err=${encodeURIComponent(err)}`);

/** Чете получена UBL фактура (XML) и я записва като покупка. */
export async function importUbl(fd: FormData) {
  await requireRole("accountant");
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) back("Изберете XML файл.");
  const file = f as File;
  if (file.size > 5_000_000) back("Файлът е твърде голям.");
  let p;
  try { p = parseUbl(await file.text()); } catch (e) { back(e instanceof Error ? e.message : "Файлът не може да бъде прочетен."); }
  if (!p) back("Файлът не може да бъде прочетен.");
  const doc = p!;
  if (doc.currency !== "EUR") back(`Фактурата е във ${doc.currency}. Засега се приемат само фактури в евро.`);
  if (!doc.number || !/^\d{4}-\d{2}-\d{2}$/.test(doc.date)) back("Във файла липсва номер или дата на фактурата.");
  if (!doc.lines.length) back("Във файла няма редове.");
  const category = String(fd.get("category") ?? "other") || "other";
  const rcChoice = String(fd.get("rc_type") ?? "auto");
  const pg = await db();
  let id = 0;
  try {
    id = await pg.transaction(async (t) => {
      const s = doc.seller;
      let partyId = s.eik ? (await t.query<{ id: number }>("select id from parties where eik=$1 limit 1", [s.eik])).rows[0]?.id : undefined;
      if (!partyId && s.vatNo) partyId = (await t.query<{ id: number }>("select id from parties where upper(vat_no)=upper($1) limit 1", [s.vatNo])).rows[0]?.id;
      if (!partyId) partyId = (await t.query<{ id: number }>("insert into parties (name, eik, vat_no, country) values ($1,$2,$3,$4) returning id",
        [s.name, s.eik, s.vatNo, s.country === "BG" ? "BG" : s.country || "EU"])).rows[0].id;
      if (await duplicateNumber(t, "in", doc.number, partyId)) throw new Error(`Фактура № ${doc.number} от ${s.name} вече е въведена.`);
      const foreign = (s.country ?? "BG") !== "BG";
      const rcType: RcType | null = !foreign || doc.vat > 0 || rcChoice === "none" ? null : rcChoice === "vop" ? "vop" : "services";
      const lines: LineIn[] = doc.lines.map((l) => ({
        description: l.description, unit: l.unit, qty: l.qty, price: Math.round(l.price),
        vat_rate: rcType ? 20 : l.vat_rate, vat_reason: !rcType && l.vat_rate === 0 ? (l.vat_cat === "E" ? "exempt" : "other0") : null, category,
      }));
      return createInvoice(t, {
        kind: "in", number: doc.number, partyId, date: doc.date, due: doc.due || doc.date, lines,
        docType: doc.docType, rcType, protocolNo: rcType ? await nextDocNumber(t) : null,
      });
    });
  } catch (e) { back(e instanceof Error ? e.message : String(e)); }
  // сверка на сумите с файла
  const r = (await pg.query<{ net: number; vat: number; rc_vat: number }>("select net, vat, rc_vat from invoices where id=$1", [id])).rows[0];
  const diff = Math.abs(Math.abs(r.net + r.vat) - doc.total) > 2 && !(r.rc_vat && Math.abs(Math.abs(r.net) - doc.total) <= 2);
  revalidatePath("/", "layout");
  redirect(`/invoices/${id}?${diff ? `err=${encodeURIComponent(`Сумата във файла е ${(doc.total / 100).toFixed(2).replace(".", ",")} €, а изчислената е различна. Проверете редовете.`)}` : "saved=1"}`);
}
