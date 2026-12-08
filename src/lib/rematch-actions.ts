"use server";
// „Засечи отново“: вече качените банкови плащания без фактура се засичат наново с фактурите
// (след като са качени още фактури или е подобрено засичането).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { ownWords } from "./matching";
import { rematchCore } from "./rematch";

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
