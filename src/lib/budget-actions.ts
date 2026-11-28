"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db } from "./db";
import { BUDGET_TYPES, ensureBudget, NAP_DEFAULTS, type BudgetType } from "./budget-pay";
import { checkIban } from "./validate";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

/** Запазва IBAN и код за вид плащане за фирмата (или връща стойностите по подразбиране). */
export async function saveBudgetCode(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureBudget(pg);
  const back = str(fd.get("back")).startsWith("/taxes/payment-order") ? str(fd.get("back")) : "/taxes/payment-order";
  const kind = str(fd.get("kind")) as BudgetType;
  if (!BUDGET_TYPES.includes(kind)) redirect(back);
  if (fd.get("reset")) {
    await pg.query("delete from budget_codes where kind=$1", [kind]);
  } else {
    const iban = str(fd.get("iban")).replace(/\s/g, "").toUpperCase(), code = str(fd.get("code")).replace(/\s/g, "");
    const e = checkIban(iban) ?? (/^\d{6}$/.test(code) ? null : "Кодът за вид плащане е 6 цифри.");
    if (e) redirect(`${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(`${NAP_DEFAULTS[kind].label}: ${e}`)}`);
    await pg.query("insert into budget_codes (kind, iban, code) values ($1,$2,$3) on conflict (kind) do update set iban=excluded.iban, code=excluded.code", [kind, iban, code]);
  }
  await audit(pg, "update", "budget_code", kind);
  revalidatePath("/taxes/payment-order");
  redirect(`${back}${back.includes("?") ? "&" : "?"}saved=1`);
}
