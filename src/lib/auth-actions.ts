"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword, createFirstUser, getUser, hasUsers, PENDING_COOKIE, pendingToken, readPending, hashPassword, listUsers, normUser, passwordProblem, saveUsers, sessionCookie, sessionToken, ROLES, type Role, type UserRec } from "./auth";
import { listCompanies } from "./db";
import { MODULES } from "./modules";
import { ACC_MODE_COOKIE, currentRole, requireRole } from "./access";
import { clearFails, clientIp, lockedFor, noteFail } from "./rate-limit";
import { logError } from "./errlog";
import { newTotpSecret, verifyTotp } from "./totp";
import { canResetUserPassword, safeLocalPath } from "./security-policy";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const safeNext = safeLocalPath;
const validName = (u: string) => /^[a-z0-9._@-]{3,40}$/.test(u);

async function startSession(u: UserRec) {
  (await cookies()).set(sessionCookie.name, await sessionToken(u), sessionCookie.opts);
}

/** Първи собственик: само когато още няма потребители. Става собственик на всички фирми. */
export async function setupOwner(fd: FormData) {
  if (hasUsers()) redirect("/login");
  const username = normUser(str(fd.get("username"))), name = str(fd.get("name")), pw = String(fd.get("password") ?? "");
  if (!validName(username)) back("/setup", "Потребителското име: 3–40 малки латински букви, цифри, точка, тире или @.");
  const p = passwordProblem(pw); if (p) back("/setup", p);
  if (pw !== String(fd.get("password2") ?? "")) back("/setup", "Паролите не съвпадат.");
  const u: UserRec = { username, name: name || username, ...hashPassword(pw), v: 1, admin: true, roles: Object.fromEntries(listCompanies().map((c) => [c.id, "owner" as Role])), createdAt: new Date().toISOString() };
  if (!createFirstUser(u)) redirect("/login");
  await startSession(u);
  revalidatePath("/", "layout");
  redirect("/");
}

export async function login(fd: FormData) {
  const username = normUser(str(fd.get("username"))), pw = String(fd.get("password") ?? ""), next = safeNext(str(fd.get("next")));
  const ip = await clientIp(), keys = [`u:${username}`, `ip:${ip}`];
  const backTo = `/login?next=${encodeURIComponent(next)}`;
  // след 5 грешни пароли за едно име (или 20 от един адрес) входът спира за 15 минути
  const wait = lockedFor(keys);
  if (wait) back(backTo, `Твърде много грешни опити. Опитайте пак след ${Math.ceil(wait / 60)} мин.`);
  const u = listUsers().find((x) => x.username === username);
  if (!u || !checkPassword(u, pw)) {
    await new Promise((r) => setTimeout(r, 400));
    if (noteFail(keys)) logError("auth", new Error("Входът е спрян за 15 минути след много грешни пароли"), { username, ip });
    back(backTo, "Грешно потребителско име или парола.");
  }
  clearFails([`u:${username}`]);
  if (u!.totp) {
    // втора стъпка: код от приложението на телефона
    (await cookies()).set(PENDING_COOKIE, await pendingToken(u!), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 300, secure: sessionCookie.opts.secure });
    redirect(`/login/2fa?next=${encodeURIComponent(next)}`);
  }
  await startSession(u!);
  revalidatePath("/", "layout");
  redirect(next);
}

/** Втора стъпка на входа: 6-цифреният код. Грешните кодове се броят заедно с грешните пароли. */
export async function login2fa(fd: FormData) {
  const next = safeNext(str(fd.get("next"))), jar = await cookies();
  const u = await readPending(jar.get(PENDING_COOKIE)?.value);
  if (!u) back(`/login?next=${encodeURIComponent(next)}`, "Времето за кода изтече. Влезте отново.");
  const ip = await clientIp(), keys = [`u:${u!.username}`, `ip:${ip}`], backTo = `/login/2fa?next=${encodeURIComponent(next)}`;
  const wait = lockedFor(keys);
  if (wait) back(backTo, `Твърде много грешни опити. Опитайте пак след ${Math.ceil(wait / 60)} мин.`);
  const step = verifyTotp(u!.totp!, str(fd.get("code")), u!.totpLast ?? -1);
  if (step === null) {
    await new Promise((r) => setTimeout(r, 400));
    if (noteFail(keys)) logError("auth", new Error("Входът е спрян за 15 минути след много грешни кодове"), { username: u!.username, ip });
    back(backTo, "Грешен или вече използван код. Изчакайте следващия код в приложението.");
  }
  const list = listUsers(), rec = list.find((x) => x.username === u!.username)!;
  rec.totpLast = step!;
  saveUsers(list);
  clearFails([`u:${rec.username}`]);
  jar.delete(PENDING_COOKIE);
  await startSession(rec);
  revalidatePath("/", "layout");
  redirect(next);
}

// ---------- Включване и изключване на двуфакторния вход (за себе си) ----------
async function me() {
  const user = await getUser();
  if (!user) redirect("/login");
  const list = listUsers(), rec = list.find((x) => x.username === user!.username);
  if (!rec) back("/users", "Входът е изключен (AUTH_DISABLED).");
  return { list, rec: rec! };
}
/** Стъпка 1: нов ключ, който се показва за въвеждане в приложението. */
export async function start2fa() {
  const { list, rec } = await me();
  rec.totpPending = newTotpSecret();
  saveUsers(list);
  redirect("/users#2fa");
}
/** Стъпка 2: потвърждение с първия код. Едва тогава двуфакторният вход се включва. */
export async function confirm2fa(fd: FormData) {
  const { list, rec } = await me();
  if (!rec.totpPending) back("/users", "Започнете отначало.");
  const step = verifyTotp(rec.totpPending!, str(fd.get("code")));
  if (step === null) back("/users", "Кодът не съвпада. Проверете, че сте въвели ключа правилно и часът на телефона е верен.");
  rec.totp = rec.totpPending; rec.totpLast = step!; delete rec.totpPending;
  rec.v += 1; // другите отворени сесии (без код) спират да важат
  saveUsers(list);
  await startSession(rec);
  redirect("/users?saved=1#2fa");
}
/** Изключване: с паролата, за да не може някой на отключен компютър да го махне. */
export async function disable2fa(fd: FormData) {
  const { list, rec } = await me();
  if (!checkPassword(rec, String(fd.get("password") ?? ""))) back("/users", "Грешна парола.");
  delete rec.totp; delete rec.totpPending; delete rec.totpLast;
  saveUsers(list);
  redirect("/users?saved=1#2fa");
}
export async function cancel2fa() {
  const { list, rec } = await me();
  delete rec.totpPending;
  saveUsers(list);
  redirect("/users#2fa");
}

export async function logout() {
  (await cookies()).delete(sessionCookie.name);
  revalidatePath("/", "layout");
  redirect("/login");
}

// ---------- Управление на потребители (собственик на активната фирма) ----------
export async function addUser(fd: FormData) {
  const { companyId } = await requireRole("owner");
  const username = normUser(str(fd.get("username"))), name = str(fd.get("name")), pw = String(fd.get("password") ?? ""), role = str(fd.get("role")) as Role;
  if (!validName(username)) back("/users", "Потребителското име: 3–40 малки латински букви, цифри, точка, тире или @.");
  const p = passwordProblem(pw); if (p) back("/users", p);
  if (!(role in ROLES)) back("/users", "Изберете роля.");
  const list = listUsers();
  if (list.some((x) => x.username === username)) back("/users", "Вече има потребител с това име.");
  list.push({ username, name: name || username, ...hashPassword(pw), v: 1, roles: { [companyId]: role }, createdAt: new Date().toISOString() });
  saveUsers(list);
  redirect("/users?saved=1");
}

export async function setUserRole(fd: FormData) {
  const { user, companyId } = await requireRole("owner");
  const username = str(fd.get("username")), role = str(fd.get("role"));
  if (username === user.username) back("/users", "Не можете да промените собствената си роля.");
  const list = listUsers(), u = list.find((x) => x.username === username);
  if (!u) back("/users", "Няма такъв потребител.");
  if (u!.admin) back("/users", "Главният собственик има достъп до всички фирми.");
  if (role in ROLES) u!.roles[companyId] = role as Role; else delete u!.roles[companyId];
  saveUsers(list);
  redirect("/users?saved=1");
}

export async function setUserModules(fd: FormData) {
  const { companyId } = await requireRole("owner");
  const username = str(fd.get("username"));
  const list = listUsers(), u = list.find((x) => x.username === username);
  if (!u) back("/users", "Няма такъв потребител.");
  if (u!.admin || u!.roles[companyId] === "owner") back("/users", "Собственикът има достъп до всички раздели.");
  const open = fd.getAll("open").map(String);
  const denied = MODULES.map((m) => m.key as string).filter((k) => !open.includes(k));
  u!.denied = { ...(u!.denied ?? {}) };
  if (denied.length) u!.denied[companyId] = denied; else delete u!.denied[companyId];
  saveUsers(list);
  redirect("/users?saved=1");
}

export async function resetPassword(fd: FormData) {
  const { user } = await requireRole("owner");
  const username = str(fd.get("username")), pw = String(fd.get("password") ?? "");
  const p = passwordProblem(pw); if (p) back("/users", p);
  const list = listUsers(), u = list.find((x) => x.username === username);
  if (!u) back("/users", "Няма такъв потребител.");
  // Паролата и двуфакторният вход дават достъп до всички фирми на потребителя.
  if (!canResetUserPassword(user)) back("/users", "Само главният собственик може да задава пароли. Потребителят може сам да смени своята парола.");
  Object.assign(u!, hashPassword(pw), { v: u!.v + 1 }); // старите сесии спират да важат
  // чужда парола: изключва и двуфакторния вход (най-честата причина е изгубен телефон); човекът го включва наново
  if (u!.username !== user.username) { delete u!.totp; delete u!.totpPending; delete u!.totpLast; }
  saveUsers(list);
  if (u!.username === user.username) await startSession(u!);
  redirect("/users?saved=1");
}

export async function removeUser(fd: FormData) {
  const { user } = await requireRole("owner");
  const username = str(fd.get("username"));
  if (!user.admin) back("/users", "Само главният собственик може да изтрива потребители. Можете да махнете достъпа до фирмата.");
  if (username === user.username) back("/users", "Не можете да изтриете себе си.");
  saveUsers(listUsers().filter((x) => x.username !== username));
  redirect("/users?saved=1");
}

/** Собствената парола: за всеки влязъл потребител. */
export async function changeOwnPassword(fd: FormData) {
  const me = await getUser();
  if (!me) redirect("/login");
  const old = String(fd.get("old") ?? ""), pw = String(fd.get("password") ?? "");
  const list = listUsers(), u = list.find((x) => x.username === me!.username);
  if (!u) back("/users", "Входът е изключен (AUTH_DISABLED).");
  if (!checkPassword(u!, old)) back("/users", "Текущата парола е грешна.");
  const p = passwordProblem(pw); if (p) back("/users", p);
  Object.assign(u!, hashPassword(pw), { v: u!.v + 1 });
  saveUsers(list);
  await startSession(u!);
  redirect("/users?saved=1");
}

/** Режим „за счетоводител“ (показва записите Дт/Кт). */
export async function setAccountantMode(fd: FormData) {
  await currentRole();
  (await cookies()).set(ACC_MODE_COOKIE, fd.get("on") === "1" ? "1" : "0", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
  redirect(safeNext(str(fd.get("next")) || "/more"));
}
