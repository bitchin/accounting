import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readSession, signSession, SESSION_COOKIE, SESSION_DAYS } from "./session-token";

// ---------- Потребители: общ регистър ${DATA_DIR}/users.json ----------
export type Role = "owner" | "accountant" | "viewer";
export const ROLES: Record<Role, string> = { owner: "Собственик", accountant: "Счетоводител", viewer: "Само преглед" };
const RANK: Record<Role, number> = { viewer: 1, accountant: 2, owner: 3 };
export const atLeast = (r: Role | null | undefined, min: Role) => !!r && RANK[r] >= RANK[min];

/** totp: ключът за двуфакторния вход (ако е включен); totpPending: ключ, който още не е потвърден с код; totpLast: последният използван код. */
export type UserRec = { username: string; name: string; salt: string; hash: string; v: number; admin?: boolean; roles: Record<string, Role>; createdAt: string;
  totp?: string; totpPending?: string; totpLast?: number;
  /** Забранени раздели по фирми (ключове от modules.ts). Липсва = достъп до всички. */
  denied?: Record<string, string[]> };
export type User = Omit<UserRec, "salt" | "hash" | "totp" | "totpPending" | "totpLast"> & { has2fa: boolean };

/** AUTH_DISABLED=1 изключва входа: всеки е собственик (за тестове и локална работа). */
export const authDisabled = () => process.env.AUTH_DISABLED === "1";
const ANON: User = { username: "admin", name: "Без вход", v: 0, admin: true, roles: {}, createdAt: "", has2fa: false };

const dir = () => process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const usersFile = () => path.join(dir(), "users.json");

/**
 * Потребителите. Липсващ файл = още няма потребители (първо пускане).
 * Повреден файл = грешка: никога не се приема за „няма потребители“, иначе /setup би се отворил за всеки.
 */
export function listUsers(): UserRec[] {
  let raw: string;
  try { raw = fs.readFileSync(usersFile(), "utf8"); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return []; throw e; }
  try { const v = JSON.parse(raw); if (Array.isArray(v)) return v as UserRec[]; } catch { /* по-долу */ }
  throw new Error(`Файлът с потребителите ${usersFile()} е повреден. Входът е спрян, за да не може някой да създаде нов собственик. Възстановете го от ${usersFile()}.bak.`);
}
export function saveUsers(list: UserRec[]) {
  fs.mkdirSync(dir(), { recursive: true });
  const f = usersFile(), tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
  try { fs.copyFileSync(f, f + ".bak"); } catch { /* още няма файл */ }
  fs.renameSync(tmp, f);
}
/** Има ли потребители: файлът съществува. Дори празен или повреден, той държи /setup затворен. */
export const hasUsers = () => fs.existsSync(usersFile());
/** Първият собственик: файлът се създава само ако го няма, така две едновременни заявки не могат да създадат двама. */
export function createFirstUser(u: UserRec): boolean {
  fs.mkdirSync(dir(), { recursive: true });
  try { fs.writeFileSync(usersFile(), JSON.stringify([u], null, 2), { mode: 0o600, flag: "wx" }); return true; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return false; throw e; }
}

/** Тайният ключ за подписа: AUTH_SECRET или файл ${DATA_DIR}/secret.key (създава се сам). */
export function secret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  const f = path.join(dir(), "secret.key");
  try { const s = fs.readFileSync(f, "utf8").trim(); if (s) return s; } catch { /* няма още */ }
  fs.mkdirSync(dir(), { recursive: true });
  const s = crypto.randomBytes(32).toString("hex");
  try { fs.writeFileSync(f, s, { mode: 0o600, flag: "wx" }); return s; } catch { return fs.readFileSync(f, "utf8").trim(); }
}

// ---------- Пароли: scrypt + сол ----------
export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString("hex") };
}
export function checkPassword(u: Pick<UserRec, "salt" | "hash">, pw: string) {
  const a = crypto.scryptSync(pw, u.salt, 64), b = Buffer.from(u.hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const normUser = (s: string) => s.trim().toLowerCase();
export function passwordProblem(pw: string) {
  return pw.length < 8 ? "Паролата трябва да е поне 8 знака." : null;
}
export const strip = ({ salt: _s, hash: _h, totp, totpPending: _p, totpLast: _l, ...u }: UserRec): User => ({ ...u, has2fa: !!totp }); // eslint-disable-line @typescript-eslint/no-unused-vars

// ---------- Сесия ----------
export async function sessionToken(u: UserRec) {
  return signSession({ u: u.username, v: u.v, exp: Date.now() + SESSION_DAYS * 864e5 }, secret());
}
export const sessionCookie = { name: SESSION_COOKIE, opts: { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: SESSION_DAYS * 86400, secure: process.env.COOKIE_SECURE === "1" } };

// ---------- Втора стъпка на входа (двуфакторен) ----------
// След вярна парола, ако е включен двуфакторен вход, се дава само временна бисквитка за 5 минути. Тя е подписана
// с друг ключ, затова не може да се използва като истинска сесия.
export const PENDING_COOKIE = "login2fa";
const pendingSecret = () => secret() + ":2fa";
export const pendingToken = (u: UserRec) => signSession({ u: u.username, v: u.v, exp: Date.now() + 5 * 60_000 }, pendingSecret());
export async function readPending(token: string | undefined): Promise<UserRec | null> {
  const p = await readSession(token, pendingSecret());
  if (!p) return null;
  const u = listUsers().find((x) => x.username === p.u);
  return u && u.v === p.v && u.totp ? u : null;
}

/** Влезлият потребител (подписът се проверява тук), или null. Извън заявка (скрипт) връща null. */
export async function getUser(): Promise<User | null> {
  if (authDisabled()) return ANON;
  let token: string | undefined;
  try { const { cookies } = await import("next/headers"); token = (await cookies()).get(SESSION_COOKIE)?.value; } catch { return null; }
  const p = await readSession(token, secret());
  if (!p) return null;
  const u = listUsers().find((x) => x.username === p.u);
  return u && u.v === p.v ? strip(u) : null;
}

/** Ролята на потребителя във фирмата. Администраторът (първият собственик) е собственик навсякъде. */
/** Забранените раздели на потребителя във фирмата. Собственикът и главният собственик нямат ограничения. */
export function deniedIn(u: Pick<User, "admin" | "roles" | "denied"> | null, companyId: string): string[] {
  if (!u || u.admin || u.roles[companyId] === "owner") return [];
  return u.denied?.[companyId] ?? [];
}

export function roleIn(u: Pick<User, "admin" | "roles"> | null, companyId: string): Role | null {
  if (!u) return null;
  if (u.admin) return "owner";
  return u.roles[companyId] ?? null;
}

/** Има ли достъп до фирмата. */
export const canSee = (u: User | null, companyId: string) => !!roleIn(u, companyId);

/** Дава роля на потребител (при създаване на фирма създателят става собственик). */
export function grantRole(username: string, companyId: string, role: Role | null) {
  const list = listUsers();
  const u = list.find((x) => x.username === username);
  if (!u) return;
  if (role) u.roles[companyId] = role; else delete u.roles[companyId];
  saveUsers(list);
}
