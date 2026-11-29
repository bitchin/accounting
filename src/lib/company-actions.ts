"use server";
import { ensureNapCodes } from "./nap-codes";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { activeCompanyId, allowedCompanies, audit, db, dbFor, listCompanies, saveCompanies } from "./db";
import { requireRole } from "./access";
import { checkIban } from "./validate";
import { getUser, grantRole } from "./auth";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const YEAR = 60 * 60 * 24 * 365;

function slug(name: string) {
  const map: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
  const s = name.toLowerCase().split("").map((ch) => map[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  return s || "firma";
}

function fields(fd: FormData) {
  const vatRegistered = fd.get("vat_registered") === "on";
  const eik = str(fd.get("eik")).replace(/\D/g, "");
  let vatNo = str(fd.get("vat_no")).replace(/\s/g, "").toUpperCase();
  if (vatRegistered && !vatNo && eik) vatNo = `BG${eik}`;
  if (!vatRegistered) vatNo = "";
  return {
    name: str(fd.get("name")), eik, vat_no: vatNo, vat_registered: vatRegistered, address: str(fd.get("address")), manager: str(fd.get("manager")),
    owner: str(fd.get("owner")) || str(fd.get("manager")).split(" ")[0] || "", iban: str(fd.get("iban")).replace(/\s/g, "").toUpperCase(), bank: str(fd.get("bank")),
    accountant: str(fd.get("accountant")), email: str(fd.get("email")), phone: str(fd.get("phone")),
  };
}
function check(v: ReturnType<typeof fields>, url: string) {
  if (!v.name) back(url, "Въведете името на фирмата.");
  if (!/^(\d{9}|\d{13})$/.test(v.eik)) back(url, "ЕИК трябва да е 9 или 13 цифри.");
  // IBAN от всяка държава (Revolut, Wise, чуждестранни банки): формат и контролни цифри по модул 97
  const ibanErr = checkIban(v.iban);
  if (ibanErr) back(url, ibanErr);
}
type S = ReturnType<typeof fields>;
const SAVE = "update settings set name=$1, eik=$2, vat_no=$3, vat_registered=$4, address=$5, manager=$6, owner=$7, iban=$8, bank=$9, accountant=$10, email=$11, phone=$12 where id=1";
const vals = (v: S) => [v.name, v.eik, v.vat_no, v.vat_registered, v.address, v.manager, v.owner, v.iban, v.bank, v.accountant, v.email, v.phone];

export async function saveSettings(fd: FormData) {
  await requireRole("accountant");
  const v = fields(fd);
  check(v, "/settings");
  const pg = await db();
  await pg.query(SAVE, vals(v));
  // името в регистъра на фирмите също се обновява
  const id = await activeCompanyId();
  saveCompanies(listCompanies().map((c) => (c.id === id ? { ...c, name: v.name, eik: v.eik } : c)));
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

export async function createCompany(fd: FormData) {
  const me = await getUser();
  if (!me) redirect("/login");
  const v = fields(fd);
  check(v, "/companies/new");
  const list = listCompanies();
  if (list.some((c) => c.eik === v.eik)) back("/companies/new", "Фирма с този ЕИК вече съществува.");
  let id = slug(v.name), n = 2;
  while (list.some((c) => c.id === id)) id = `${slug(v.name)}-${n++}`;
  saveCompanies([...list, { id, name: v.name, eik: v.eik, createdAt: new Date().toISOString() }]);
  grantRole(me!.username, id, "owner"); // създателят е собственик
  const pg = await dbFor(id);
  await pg.query(SAVE, vals(v));
  await audit(pg, "create", "company", id, { name: v.name, eik: v.eik });
  (await cookies()).set("company", id, { path: "/", maxAge: YEAR, sameSite: "lax" });
  revalidatePath("/", "layout");
  redirect("/?welcome=1");
}

export async function switchCompany(fd: FormData) {
  const id = str(fd.get("id"));
  if (!(await allowedCompanies()).some((c) => c.id === id)) back("/companies", "Фирмата не съществува или нямате достъп до нея.");
  (await cookies()).set("company", id, { path: "/", maxAge: YEAR, sameSite: "lax" });
  revalidatePath("/", "layout");
  redirect("/");
}

/** Кодове за НАП: КИД, ЕКАТТЕ, ЕГН на управителя, град и пощенски код. */
export async function saveNapCodes(fd: FormData) {
  await requireRole("accountant");
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  const kid = v("kid"), ekatte = v("ekatte"), egn = v("manager_egn"), postcode = v("postcode");
  if (kid && !/^\d{2}\.?\d{1,2}$/.test(kid)) redirect(`/settings?err=${encodeURIComponent("КИД е 4 цифри, напр. 10.39 или 1039.")}`);
  if (ekatte && !/^\d{5}$/.test(ekatte)) redirect(`/settings?err=${encodeURIComponent("ЕКАТТЕ е 5 цифри, напр. 68134 за София.")}`);
  if (egn && !/^\d{10}$/.test(egn)) redirect(`/settings?err=${encodeURIComponent("ЕГН на управителя трябва да е 10 цифри.")}`);
  if (postcode && !/^\d{4}$/.test(postcode)) redirect(`/settings?err=${encodeURIComponent("Пощенският код е 4 цифри.")}`);
  const tp = Number(v("noi_ro")) || null;
  const pg = await db();
  await ensureNapCodes(pg);
  await pg.query("update settings set kid=$1, ekatte=$2, manager_egn=$3, city=$4, postcode=$5, noi_ro=$6", [kid.replace(".", ""), ekatte, egn, v("city"), postcode, tp]);
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

/** Скрива или показва картата „Първи стъпки“ на началната страница. */
export async function setOnboardingHidden(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await pg.query("alter table settings add column if not exists onboarding_hidden boolean not null default false");
  await pg.query("update settings set onboarding_hidden=$1 where id=1", [fd.get("hidden") === "1"]);
  revalidatePath("/", "layout");
  redirect(fd.get("hidden") === "1" ? "/" : "/?steps=1");
}
