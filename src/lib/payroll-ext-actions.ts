"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db } from "./db";
import { ensurePayrollExt } from "./payroll-ext";
import { annualTax } from "./payroll-annual";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const safe = (u: string, d: string) => (u.startsWith("/") && !u.startsWith("//") ? u : d);

async function pgx() { const pg = await db(); await ensurePayrollExt(pg); return pg; }
async function isApproved(y: number, m: number) {
  const pg = await db();
  return (await pg.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m])).rows.length > 0;
}

// ---------- Видове начисления и удръжки ----------
export async function savePayItemType(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const id = Number(fd.get("id")) || 0, name = str(fd.get("name")), kind = str(fd.get("kind")) === "deduction" ? "deduction" : "earning";
  const url = safe(str(fd.get("back")), "/payroll/items");
  if (!name) back(url, "Въведете име на вида.");
  const v = [name, kind, fd.get("taxable") === "on", fd.get("insurable") === "on", fd.get("in_kind") === "on", Math.max(0, cents(fd.get("exempt_limit"))), Math.max(0, cents(fd.get("default_amount")))];
  if (id) await pg.query("update pay_item_types set name=$2, kind=$3, taxable=$4, insurable=$5, in_kind=$6, exempt_limit=$7, default_amount=$8 where id=$1", [id, ...v]);
  else await pg.query("insert into pay_item_types (name, kind, taxable, insurable, in_kind, exempt_limit, default_amount) values ($1,$2,$3,$4,$5,$6,$7)", v);
  await audit(pg, id ? "update" : "create", "pay_item_type", id || null, { name });
  done(`${url}${url.includes("?") ? "&" : "?"}saved=1`);
}

export async function togglePayItemType(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  await pg.query("update pay_item_types set active = not active where id=$1", [Number(fd.get("id"))]);
  done(safe(str(fd.get("back")), "/payroll/items"));
}

type Target = { kind: "bonus" | "deduction" | "advance"; type_id: number | null; taxable: boolean | null; insurable: boolean | null; in_kind: boolean | null; exempt: number | null; note: string };
/** Разчита полето „вид“: стандартен (kind:bonus) или свой (type:5). */
async function resolveKind(v: string, note: string): Promise<Target | string> {
  const pg = await pgx();
  if (v.startsWith("type:")) {
    const t = (await pg.query<{ id: number; name: string; kind: string; taxable: boolean; insurable: boolean; in_kind: boolean; exempt_limit: number }>("select * from pay_item_types where id=$1", [Number(v.slice(5))])).rows[0];
    if (!t) return "Няма такъв вид.";
    return { kind: t.kind === "deduction" ? "deduction" : "bonus", type_id: t.id, taxable: t.taxable, insurable: t.insurable, in_kind: t.in_kind, exempt: t.exempt_limit || null, note: note ? `${t.name}: ${note}` : t.name };
  }
  const k = v.replace(/^kind:/, "");
  if (!["bonus", "deduction", "advance"].includes(k)) return "Невалиден вид.";
  return { kind: k as Target["kind"], type_id: null, taxable: null, insurable: null, in_kind: null, exempt: null, note };
}

async function insertItem(empId: number, y: number, m: number, amount: number, t: Target, forY: number | null, forM: number | null) {
  const pg = await pgx();
  // ваучерите: необлагаемият лимит е на месец за служител, затова се отчитат вече въведените от същия вид
  let exempt = t.exempt;
  if (exempt && t.type_id) {
    const used = Number((await pg.query<{ s: number }>("select coalesce(sum(least(amount, coalesce(exempt,0))),0)::int s from pay_items where employee_id=$1 and year=$2 and month=$3 and type_id=$4", [empId, y, m, t.type_id])).rows[0].s);
    exempt = Math.max(0, exempt - used);
  }
  await pg.query(`insert into pay_items (employee_id, year, month, kind, amount, note, type_id, taxable, insurable, exempt, in_kind, for_year, for_month)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [empId, y, m, t.kind, amount, t.note, t.type_id, t.taxable, t.insurable, exempt, t.in_kind, forY, forM]);
}

/** Начисление/удръжка за един служител: стандартна или от свой вид, по желание корекция за минал месец. */
export async function addPayItemExt(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), m = Number(fd.get("month")), emp = Number(fd.get("employee_id"));
  const url = `/payroll?p=${ym(y, m)}`;
  const amount = cents(fd.get("amount"));
  if (!(amount > 0)) back(url, "Сумата трябва да е положителна.");
  if (await isApproved(y, m)) back(url, "Заплатите за месеца са одобрени. Първо отменете одобрението.");
  const t = await resolveKind(str(fd.get("kind")), str(fd.get("note")));
  if (typeof t === "string") back(url, t);
  const tg = t as Target;
  const [fy, fm] = str(fd.get("for")).split("-").map(Number);
  let forY: number | null = null, forM: number | null = null;
  if (fy && fm && (fy !== y || fm !== m)) {
    if (fy * 100 + fm > y * 100 + m) back(url, "Корекцията може да е само за минал месец.");
    if (tg.kind !== "bonus") back(url, "Корекция за минал месец може да е само начисление.");
    if (fy < y - 1 || (fy === y - 1 && (y * 12 + m) - (fy * 12 + fm) > 16)) back(url, "Корекции се подават до 30 април на следващата година.");
    forY = fy; forM = fm;
    tg.note = `${tg.note || "Корекция"} (за ${String(fm).padStart(2, "0")}.${fy})`;
  }
  await insertItem(emp, y, m, amount, tg, forY, forM);
  done(`${url}&open=${emp}`);
}

/** Групово начисление: един вид и сума за избраните служители. */
export async function addGroupItems(fd: FormData) {
  await requireRole("accountant");
  const [y, m] = str(fd.get("p")).split("-").map(Number);
  const url = `/payroll/items?p=${ym(y, m)}`;
  if (!y || !m) back(url, "Изберете месец.");
  if (await isApproved(y, m)) back(url, "Заплатите за месеца са одобрени. Първо отменете одобрението.");
  const amount = cents(fd.get("amount"));
  if (!(amount > 0)) back(url, "Сумата трябва да е положителна.");
  const ids = fd.getAll("emp").map(Number).filter(Boolean);
  if (!ids.length) back(url, "Изберете поне един служител.");
  const t = await resolveKind(str(fd.get("kind")), str(fd.get("note")));
  if (typeof t === "string") back(url, t);
  for (const id of ids) await insertItem(id, y, m, amount, { ...(t as Target) }, null, null);
  const pg = await db();
  await audit(pg, "create", "pay_items_group", null, { y, m, count: ids.length, amount });
  done(`/payroll?p=${ym(y, m)}&group=${ids.length}`);
}

// ---------- Щатно разписание ----------
export async function savePosition(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const id = Number(fd.get("id")) || 0, name = str(fd.get("name")), nkpd = str(fd.get("nkpd")).replace(/\s/g, "");
  const units = Number(str(fd.get("units")).replace(",", ".")) || 1, min = cents(fd.get("salary_min")), max = cents(fd.get("salary_max"));
  if (!name) back("/payroll/staff", "Въведете наименование на длъжността.");
  if (nkpd && !/^\d{4,8}$/.test(nkpd)) back("/payroll/staff", "Кодът по НКПД е от 4 до 8 цифри.");
  if (max && min > max) back("/payroll/staff", "Минималната заплата е по-голяма от максималната.");
  const v = [name, nkpd || null, str(fd.get("dept")) || null, units, min, max || min];
  if (id) await pg.query("update positions set name=$2, nkpd=$3, dept=$4, units=$5, salary_min=$6, salary_max=$7 where id=$1", [id, ...v]);
  else await pg.query("insert into positions (name, nkpd, dept, units, salary_min, salary_max) values ($1,$2,$3,$4,$5,$6)", v);
  done("/payroll/staff?saved=1");
}

export async function deletePosition(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const id = Number(fd.get("id"));
  await pg.query("update employees set position_id=null where position_id=$1", [id]);
  await pg.query("delete from positions where id=$1", [id]);
  done("/payroll/staff");
}

/** Свързва служителите с длъжности от щатното разписание (и копира кода по НКПД, ако служителят няма). */
export async function assignPositions(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("pos_")) continue;
    const emp = Number(k.slice(4)), pos = Number(v) || null;
    await pg.query("update employees set position_id=$2 where id=$1", [emp, pos]);
    if (pos) await pg.query("update employees set nkpd = coalesce(nullif(nkpd,''), (select nkpd from positions where id=$2)) where id=$1", [emp, pos]);
  }
  done("/payroll/staff?saved=1");
}

// ---------- Самоосигуряващи се ----------
export async function saveSelfInsured(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const [y, m] = str(fd.get("p")).split("-").map(Number), id = Number(fd.get("employee_id"));
  const url = `/payroll/self?p=${ym(y, m)}`;
  const income = cents(fd.get("income"));
  const { self_min } = (await pg.query<{ self_min: number }>("select self_min from payroll_ext_settings where id=1")).rows[0];
  if (income < self_min) back(url, "Доходът е под минималния осигурителен доход за самоосигуряващи се.");
  await pg.query(`insert into self_insured (employee_id, year, month, income, ozm) values ($1,$2,$3,$4,$5)
    on conflict (employee_id, year, month) do update set income=excluded.income, ozm=excluded.ozm`, [id, y, m, income, fd.get("ozm") === "on"]);
  done(`${url}&saved=1`);
}

export async function markSelfPaid(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const [y, m] = str(fd.get("p")).split("-").map(Number), id = Number(fd.get("employee_id"));
  await pg.query("update self_insured set paid_on = case when paid_on is null then $4::date else null end where employee_id=$1 and year=$2 and month=$3", [id, y, m, str(fd.get("date")) || null]);
  done(`/payroll/self?p=${ym(y, m)}`);
}

export async function saveSelfMin(fd: FormData) {
  await requireRole("accountant");
  const pg = await pgx();
  const v = cents(fd.get("self_min"));
  if (v <= 0) back(`/payroll/self?p=${str(fd.get("p"))}`, "Въведете минималния доход.");
  await pg.query("update payroll_ext_settings set self_min=$1 where id=1", [v]);
  done(`/payroll/self?p=${str(fd.get("p"))}&saved=1`);
}

// ---------- Годишно преизчисляване ----------
/** Записва разликата в данъка като корекция в заплатите за избрания месец (декември или януари). */
export async function postAnnualTax(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const [py, pm] = str(fd.get("p")).split("-").map(Number);
  const url = `/payroll/annual-tax?y=${y}`;
  if (!(py === y && pm === 12) && !(py === y + 1 && pm === 1)) back(url, "Преизчисляването се прави със заплатата за декември или за януари на следващата година.");
  if (await isApproved(py, pm)) back(url, `Заплатите за ${String(pm).padStart(2, "0")}.${py} са одобрени. Първо отменете одобрението.`);
  const pg = await pgx();
  const ids = new Set(fd.getAll("emp").map(Number));
  const reliefs = new Map<number, number>();
  for (const id of ids) { const v = cents(fd.get(`relief_${id}`)); if (v > 0) reliefs.set(id, v); }
  const { rows } = await annualTax(y, reliefs);
  let n = 0;
  await pg.query("delete from pay_items where tax_adj and year=$1 and month=$2 and note like $3", [py, pm, `Годишно преизчисляване ${y}%`]);
  for (const r of rows.filter((r) => ids.has(r.id) && r.diff !== 0)) {
    await pg.query("insert into pay_items (employee_id, year, month, kind, amount, note, tax_adj) values ($1,$2,$3,'deduction',$4,$5,true)",
      [r.id, py, pm, r.diff, `Годишно преизчисляване ${y} (чл. 49 ЗДДФЛ): ${r.diff > 0 ? "доудържан" : "възстановен"} данък`]);
    n++;
  }
  await audit(pg, "create", "annual_tax", null, { y, py, pm, n });
  done(`${url}&posted=${n}`);
}
