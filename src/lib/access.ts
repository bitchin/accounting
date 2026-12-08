import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeCompanyId } from "./db";
import { userError } from "./user-error";
import { atLeast, authDisabled, deniedIn, getUser, roleIn, ROLES, type Role, type User } from "./auth";
import { deniedModule, moduleLabel } from "./modules";
import { headers } from "next/headers";

/** Ролята на влезлия потребител в активната фирма. */
export async function currentRole(): Promise<{ user: User; role: Role; companyId: string }> {
  const user = await getUser();
  if (!user) redirect("/login");
  const companyId = await activeCompanyId();
  const role = roleIn(user, companyId);
  if (!role) throw userError("Нямате достъп до тази фирма.");
  return { user, role, companyId };
}

/** Първи ред във всяко действие, което променя данни: спира потребители без нужната роля. */
export async function requireRole(min: Role = "accountant") {
  const r = await currentRole();
  if (!atLeast(r.role, min))
    throw userError(`Нямате права за това действие. Вашата роля е „${ROLES[r.role]}“, а е нужна поне „${ROLES[min]}“.`);
  const m = await deniedHere(r.user, r.companyId);
  if (m) throw userError(`Нямате достъп до раздел „${moduleLabel(m)}“. Помолете собственика да ви го даде от раздела Потребители.`);
  return r;
}

/** Разделът на текущата заявка, ако е забранен за потребителя във фирмата. */
export async function deniedHere(user: User, companyId: string) {
  const denied = deniedIn(user, companyId);
  if (!denied.length) return null;
  let path = "";
  try { path = (await headers()).get("x-pathname") ?? ""; } catch { return null; }
  return deniedModule(path, denied);
}

/** Проверка без грешка (за показване/скриване на бутони). */
export async function hasRole(min: Role) {
  try { return atLeast((await currentRole()).role, min); } catch { return false; }
}

export const ACC_MODE_COOKIE = "acc_mode";
/** Режим „за счетоводител“: показва записите Дт/Кт. По подразбиране включен за ролята счетоводител (и при AUTH_DISABLED). */
export async function isAccountantMode(): Promise<boolean> {
  const v = (await cookies()).get(ACC_MODE_COOKIE)?.value;
  if (v === "1") return true;
  if (v === "0") return false;
  if (authDisabled()) return true;
  try { const { role, user } = await currentRole(); return role === "accountant" || !!user.admin; } catch { return false; } // главният собственик по подразбиране вижда цялото меню
}
