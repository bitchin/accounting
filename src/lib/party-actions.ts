"use server";
// Сливане на повтарящи се контрагенти.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { dedupeParties, mergeParties } from "./parties";

/** „Обедини повтарящите се“: всички групи наведнъж. */
export async function mergeAllDuplicates() {
  await requireRole("accountant");
  const pg = await db();
  let n = 0;
  await pg.transaction(async (t) => { n = await dedupeParties(t); await audit(t, "merge", "party", null, { removed: n }); });
  revalidatePath("/", "layout");
  redirect(`/parties?merged=${n}`);
}

/** Слива избрана фирма в текущата (когато програмата не ги е познала сама). */
export async function mergeInto(fd: FormData) {
  await requireRole("accountant");
  const keep = Number(fd.get("id")), drop = Number(fd.get("other"));
  if (!keep || !drop || keep === drop) redirect(`/parties/${keep}?err=${encodeURIComponent("Изберете друга фирма.")}`);
  const pg = await db();
  await pg.transaction(async (t) => { await mergeParties(t, keep, [drop]); await audit(t, "merge", "party", keep, { removed: drop }); });
  revalidatePath("/", "layout");
  redirect(`/parties/${keep}?merged=1`);
}
