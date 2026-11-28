"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { ensurePayrollExt, rateOverrides } from "./payroll-ext";
import { ratesFor, type YearRates } from "./payroll";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
/** "10,92" -> 0.1092 */
const pct = (fd: FormData, k: string) => {
  const n = parseFloat(str(fd.get(k)).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n < 50 ? +(n / 100).toFixed(5) : NaN;
};
const cents = (fd: FormData, k: string) => Math.round(parseFloat(str(fd.get(k)).replace(/\s/g, "").replace(",", ".")) * 100);
const back = (y: number, q: string): never => { revalidatePath("/", "layout"); redirect(`/payroll/rates?y=${y}&${q}`); };

/** Записва ставките за година. Важат за всички неодобрени месеци от годината; одобрените остават както са запазени. */
export async function saveYearRates(fd: FormData) {
  const { user } = await requireRole("accountant");
  const y = Number(fd.get("year"));
  if (!(y >= 2020 && y <= 2100)) back(new Date().getFullYear(), `err=${encodeURIComponent("Невалидна година.")}`);
  const pg = await db();
  const cur = ratesFor(y, await rateOverrides(pg));
  const v = {
    std: { employee: { doo: pct(fd, "s_e_doo"), dzpo: pct(fd, "s_e_dzpo"), zo: pct(fd, "s_e_zo") }, employer: { doo: pct(fd, "s_r_doo"), tzpb: cur.std.employer.tzpb, dzpo: pct(fd, "s_r_dzpo"), zo: pct(fd, "s_r_zo") } },
    old: { employee: { doo: pct(fd, "o_e_doo"), dzpo: 0, zo: pct(fd, "o_e_zo") }, employer: { doo: pct(fd, "o_r_doo"), tzpb: cur.old.employer.tzpb, dzpo: 0, zo: pct(fd, "o_r_zo") } },
    unemployment: { employee: pct(fd, "u_e"), employer: pct(fd, "u_r") },
  };
  const nums = [...Object.values(v.std.employee), ...Object.values(v.std.employer), ...Object.values(v.old.employee), ...Object.values(v.old.employer), ...Object.values(v.unemployment)];
  if (nums.some((n) => Number.isNaN(n))) back(y, `err=${encodeURIComponent("Попълнете всички проценти с числа, например 10,92.")}`);
  const maxInsurable = cents(fd, "max"), minWage = cents(fd, "min");
  if (!(maxInsurable > 0) || !(minWage > 0) || minWage >= maxInsurable) back(y, `err=${encodeURIComponent("Проверете минималната заплата и максималния осигурителен доход.")}`);
  const mod: Record<string, number> = {};
  for (const g of ["1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    const raw = str(fd.get(`mod_${g}`));
    if (!raw) continue;
    const c = cents(fd, `mod_${g}`);
    if (!(c >= minWage) || c > maxInsurable) back(y, `err=${encodeURIComponent(`МОД за група ${g} трябва да е между минималната заплата и максималния осигурителен доход.`)}`);
    mod[g] = c;
  }
  const data: YearRates = { ...cur, ...v, mod: Object.keys(mod).length ? mod : undefined, year: y, maxInsurable, minWage, incomeTax: cur.incomeTax, verified: fd.get("verified") === "on", note: str(fd.get("note")).slice(0, 300) || undefined };
  await ensurePayrollExt(pg);
  await pg.query("insert into payroll_rates (year, data, updated_by) values ($1,$2,$3) on conflict (year) do update set data=excluded.data, updated_at=now(), updated_by=excluded.updated_by",
    [y, JSON.stringify(data), user.username]);
  await audit(pg, "update", "payroll_rates", y, data);
  back(y, "saved=1");
}

/** Връща вградените ставки за годината (маха записаните промени). */
export async function resetYearRates(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const pg = await db();
  await ensurePayrollExt(pg);
  await pg.query("delete from payroll_rates where year=$1", [y]);
  await audit(pg, "delete", "payroll_rates", y);
  back(y, "saved=1");
}

/** ТЗПБ: зависи от основната икономическа дейност на фирмата (КИД), от 0,4% до 1,1%. */
export async function saveTzpb(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")) || new Date().getFullYear();
  const t = pct(fd, "tzpb");
  if (!(t >= 0.004 && t <= 0.011)) back(y, `err=${encodeURIComponent("ТЗПБ е между 0,4% и 1,1% според дейността на фирмата.")}`);
  const pg = await db();
  await ensurePayrollExt(pg);
  await pg.query("update payroll_ext_settings set tzpb=$1 where id=1", [t]);
  await audit(pg, "update", "payroll_settings", 1, { tzpb: t });
  back(y, "saved=1");
}
