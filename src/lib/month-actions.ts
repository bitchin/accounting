"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db, lockedUntil } from "./db";
import { confirmStep, monthSteps } from "./month-close";

const PERIOD = /^(\d{4})-(\d{2})$/;
const back = (p: string, q: string): never => redirect(`/month?p=${p}${q}`);

export async function setMonthConfirm(fd: FormData) {
  await requireRole("accountant");
  const period = String(fd.get("period") ?? ""), step = String(fd.get("step") ?? "");
  if (!PERIOD.test(period) || !/^[a-z]+$/.test(step)) redirect("/month");
  await confirmStep(period, step, fd.get("on") === "1");
  revalidatePath("/month");
  const next = String(fd.get("next") ?? "");
  back(period, /^[a-z]+$/.test(next) ? `&s=${next}` : "");
}

/** Заключва месеца само ако критичните стъпки са изпълнени. */
export async function lockMonth(fd: FormData) {
  await requireRole("accountant");
  const period = String(fd.get("period") ?? "");
  const m = PERIOD.exec(period);
  if (!m) redirect("/month");
  const r = await monthSteps(Number(m![1]), Number(m![2]));
  if (!r.ready) back(period, `&err=${encodeURIComponent("Има неизпълнени задължителни стъпки: " + r.criticalOpen.map((s) => s.title).join(", ") + ".")}`);
  const pg = await db();
  const prev = await lockedUntil(pg);
  if (prev && prev >= r.to) back(period, "");
  await pg.query("update settings set locked_until=$1 where id=1", [r.to]);
  await audit(pg, "lock", "period", null, { locked_until: r.to, previous: prev, via: "month" });
  revalidatePath("/", "layout");
  back(period, "&locked=1");
}
