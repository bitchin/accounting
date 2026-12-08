"use server";
// „Засечи отново“: вече качените банкови плащания без фактура се засичат наново с фактурите
// (след като са качени още фактури или е подобрено засичането).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { ownWords } from "./matching";
import { deductPlatformInvoice, rematchCore } from "./rematch";

export async function rematchBank(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(fd.get("from") ?? "")) ? String(fd.get("from")) : "1900-01-01";
  const own = await ownWords(pg);
  let c = { payments: 0, linked: 0, pos: 0, check: 0 };
  await pg.transaction(async (t) => {
    c = await rematchCore(t, from, own);
    await audit(t, "rematch", "payment", null, { from, ...c });
  });
  revalidatePath("/", "layout");
  redirect(`/bank?rematched=${c.payments}&linked=${c.linked}&pos=${c.pos}&check=${c.check}`);
}

/** „Удържана от платформата“: фактурата на Bolt, Glovo или Wolt е платена, като е приспадната от превода им (Дт 401 / Кт 4982). */
export async function deductPlatform(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  let err = "";
  await pg.transaction(async (t) => {
    const r = (await t.query<{ date: string; kind: string; annulled: boolean; left: number }>(`select i.date::text, i.kind, i.annulled_at is not null annulled,
      (i.net + i.vat - coalesce((select sum(amount) from payments where invoice_id=i.id),0))::int "left" from invoices i where i.id=$1`, [id])).rows[0];
    if (!r || r.kind !== "in" || r.annulled) { err = "Документът не е получена фактура."; return; }
    if (r.left <= 0) { err = "Фактурата вече е платена."; return; }
    const pid = await deductPlatformInvoice(t, id, r.left, r.date);
    await audit(t, "deduct", "payment", pid, { invoice: id, amount: r.left });
  });
  revalidatePath("/", "layout");
  redirect(err ? `/invoices/${id}?err=${encodeURIComponent(err)}` : `/invoices/${id}?saved=1`);
}
