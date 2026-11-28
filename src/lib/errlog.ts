import fs from "fs";
import path from "path";

// Дневник на грешките: logs/errors.log в папката на проекта. Един ред JSON на грешка.
export const LOG_FILE = path.join(process.env.LOG_DIR ?? path.join(process.cwd(), "logs"), "errors.log");

export function logError(source: string, err: unknown, extra?: Record<string, unknown>) {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : JSON.stringify(err));
    const entry = { time: new Date().toISOString(), source, message: e.message, digest: (e as { digest?: string }).digest, stack: e.stack?.split("\n").slice(0, 12).join("\n"), ...extra };
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    // не по-голям от ~2 MB: старият файл се преименува
    try { if (fs.statSync(LOG_FILE).size > 2_000_000) fs.renameSync(LOG_FILE, LOG_FILE + ".old"); } catch {}
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n");
  } catch { /* дневникът никога не трябва да чупи програмата */ }
}

export function readErrors(limit = 100) {
  try {
    return fs.readFileSync(LOG_FILE, "utf8").trim().split("\n").filter(Boolean).slice(-limit).reverse()
      .map((l) => { try { return JSON.parse(l) as { time: string; source: string; message: string; stack?: string; url?: string; digest?: string }; } catch { return null; } })
      .filter((x): x is NonNullable<typeof x> => !!x);
  } catch { return []; }
}
