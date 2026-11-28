import "server-only";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { audit, dataDir, dbFor, listCompanies } from "./db";
import { decrypt, encrypt } from "./crypto-box";
import { swapDatabaseDirectory } from "./backup-swap";

// Архив на данните на фирма: PGlite dumpDataDir (tar.gz на цялата база).
export const KEEP_DAILY = 14;
const g = globalThis as unknown as { __dbs?: Map<string, Promise<PGlite>>; __autoBackup?: Map<string, string> };

export const backupDir = (id: string) => path.join(dataDir(), "backups", id);
function pgDir(id: string) {
  const c = listCompanies().find((x) => x.id === id);
  if (!c) throw new Error(`Няма фирма ${id}`);
  return path.join(c.legacy ? dataDir() : path.join(dataDir(), "companies", id), "pgdata");
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const today = () => new Date().toISOString().slice(0, 10);

/** Целият архив на фирмата като tar.gz. */
export async function dumpCompany(id: string): Promise<Buffer> {
  const pg = await dbFor(id);
  const blob = await pg.dumpDataDir("gzip");
  return Buffer.from(await blob.arrayBuffer());
}

export type BackupFile = { name: string; size: number; at: string };
export function listBackups(id: string): BackupFile[] {
  const d = backupDir(id);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith(".tar.gz")).map((name) => {
    const st = fs.statSync(path.join(d, name));
    return { name, size: st.size, at: st.mtime.toISOString() };
  }).sort((a, b) => b.at.localeCompare(a.at));
}
export function readBackup(id: string, name: string): Buffer | null {
  if (!/^[\w.-]+\.tar\.gz$/.test(name)) return null;
  const f = path.join(backupDir(id), name);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

async function writeBackup(id: string, name: string) {
  const d = backupDir(id);
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, name);
  const data = encrypt(await dumpCompany(id));
  fs.writeFileSync(f + ".tmp", data);
  fs.renameSync(f + ".tmp", f);
  // допълнително копие извън програмата (напр. папка в iCloud Drive или Dropbox)
  const copy = process.env.BACKUP_COPY_DIR;
  if (copy) {
    try { const d2 = path.join(copy, id); fs.mkdirSync(d2, { recursive: true }); fs.writeFileSync(path.join(d2, name), data); }
    catch (e) { console.error("Копието на архива в BACKUP_COPY_DIR не успя", e); }
  }
  return f;
}

/** Дневен архив <дата>.tar.gz (ако още няма за днес); пазят се последните 14 дневни. */
export async function dailyBackup(id: string): Promise<string | null> {
  const name = `${today()}.tar.gz`;
  if (fs.existsSync(path.join(backupDir(id), name))) return null;
  const f = await writeBackup(id, name);
  const daily = fs.readdirSync(backupDir(id)).filter((x) => /^\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(x)).sort();
  for (const old of daily.slice(0, Math.max(0, daily.length - KEEP_DAILY))) fs.unlinkSync(path.join(backupDir(id), old));
  return f;
}

/** Пуска дневния архив най-много веднъж на ден за фирма, без да чака (извиква се при отваряне на страница). */
export function autoBackup(id: string) {
  g.__autoBackup ??= new Map();
  if (g.__autoBackup.get(id) === today() || process.env.BACKUP_DISABLED === "1") return;
  g.__autoBackup.set(id, today());
  dailyBackup(id).catch((e) => { console.error("Автоматичният архив не успя", id, e); g.__autoBackup!.delete(id); });
}

/**
 * Нощен архив на всички фирми, без някой да отваря програмата. Пуска се от instrumentation.ts на всеки час;
 * dailyBackup прави най-много един архив на ден за фирма. Резултатът се записва в backups/status.json.
 */
export async function backupAll(): Promise<{ ok: string[]; failed: { id: string; error: string }[] }> {
  const ok: string[] = [], failed: { id: string; error: string }[] = [];
  if (process.env.BACKUP_DISABLED === "1") return { ok, failed };
  for (const c of listCompanies()) {
    try { await dailyBackup(c.id); ok.push(c.id); }
    catch (e) { failed.push({ id: c.id, error: (e as Error).message }); }
  }
  try {
    fs.mkdirSync(path.join(dataDir(), "backups"), { recursive: true });
    fs.writeFileSync(path.join(dataDir(), "backups", "status.json"), JSON.stringify({ at: new Date().toISOString(), encrypted: !!process.env.BACKUP_KEY, ok, failed }, null, 2));
  } catch { /* само за справка */ }
  return { ok, failed };
}
export type BackupStatus = { at: string; encrypted: boolean; ok: string[]; failed: { id: string; error: string }[] };
export function backupStatus(): BackupStatus | null {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir(), "backups", "status.json"), "utf8")); } catch { return null; }
}

/** Възстановява фирма от архив. Преди това прави копие на текущите данни (архив + старата папка). */
export async function restoreCompany(id: string, raw: Buffer): Promise<{ before: string }> {
  const data = decrypt(raw);
  const dir = pgDir(id), s = `${stamp()}-${crypto.randomUUID()}`;
  // 1) проверка: архивът се отваря и има таблица settings
  const tmp = `${dir}.restore-${s}`;
  let test: PGlite | undefined;
  try {
    test = new PGlite(tmp, { loadDataDir: new Blob([new Uint8Array(data)]) });
    await test.query("select 1 from settings");
    await test.close();
    test = undefined;
  } catch {
    await test?.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true }); // само временната папка от проверката
    throw new Error("Файлът не е архив от тази програма или е повреден.");
  }
  // 2) копие на текущите данни
  const before = await writeBackup(id, `before-restore-${s}.tar.gz`);
  // 3) затваряме текущата база и сменяме папките
  const cur = g.__dbs?.get(id);
  if (cur) await (await cur).close();
  g.__dbs?.delete(id);
  let pg: PGlite | undefined;
  await swapDatabaseDirectory(dir, tmp, `${dir}.before-restore-${s}`, async () => {
    try { pg = await dbFor(id); }
    catch (error) { g.__dbs?.delete(id); throw error; }
  });
  if (!pg) throw new Error("Възстановената база не е отворена.");
  await audit(pg, "restore", "company", id, { backup_before: path.basename(before) });
  return { before };
}
