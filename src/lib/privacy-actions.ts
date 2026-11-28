"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { ensureTimesheet } from "./timesheet";

/** Анонимизира данните за контакт на напуснал служител: имейл и IBAN. Името, ЕГН и ведомостите се пазят 50 години (чл. 12 ЗСч). */
export async function anonymizeEmployee(fd: FormData) {
  await requireRole("owner");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureTimesheet(pg);
  const e = (await pg.query<{ end_date: string | null }>("select end_date::text from employees where id=$1", [id])).rows[0];
  if (!e?.end_date) redirect(`/privacy?err=${encodeURIComponent("Само за служители с прекратен договор.")}`);
  await pg.query("update employees set email=null, iban=null where id=$1", [id]);
  await pg.query("update civil_contracts set iban=null where egn=(select egn from employees where id=$1)", [id]);
  await audit(pg, "anonymize", "employee", id);
  revalidatePath("/", "layout");
  redirect("/privacy?done=1");
}
