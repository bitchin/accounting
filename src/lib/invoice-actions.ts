"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, nextDocNumber } from "./db";
import { requireRole } from "./access";

/** Следващ номер на издадените фактури. Не може да е по-малък от вече използван номер. */
export async function saveNextInvoiceNo(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const raw = String(fd.get("next_invoice_no") ?? "").replace(/\D/g, "");
  const n = Number(raw);
  if (!raw || !(n > 0) || raw.length > 10) redirect(`/settings?err=${encodeURIComponent("Номерът трябва да е до 10 цифри, по-голям от нула.")}`);
  await pg.query("update settings set next_invoice_no=null where id=1");
  const used = Number(await nextDocNumber(pg)) - 1;
  if (n <= used) redirect(`/settings?err=${encodeURIComponent(`Номер ${String(used).padStart(10, "0")} вече е използван. Следващият може да е от ${String(used + 1).padStart(10, "0")} нагоре.`)}`);
  await pg.query("update settings set next_invoice_no=$1 where id=1", [n]);
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}
