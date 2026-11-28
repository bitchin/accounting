import "server-only";

// Ограничение на опитите (в паметта на процеса; при рестарт се нулира, което е приемливо).
// Ключ: "u:<потребител>" или "ip:<адрес>". След MAX грешки за WINDOW ключът се заключва за LOCK.
type Rec = { fails: number[]; until: number };
const g = globalThis as unknown as { __rl?: Map<string, Rec> };
const map = (): Map<string, Rec> => (g.__rl ??= new Map<string, Rec>());
const WINDOW = 15 * 60_000, LOCK = 15 * 60_000;
const MAX = (k: string) => (k.startsWith("ip:") ? 20 : 5);

/** Секунди до отключване (0 = свободно). */
export function lockedFor(keys: string[]): number {
  const now = Date.now();
  return Math.max(0, ...keys.map((k) => Math.ceil(((map().get(k)?.until ?? 0) - now) / 1000)));
}

/** Отбелязва грешен опит. Връща true, ако с него някой ключ току-що се заключи. */
export function noteFail(keys: string[]): boolean {
  const now = Date.now();
  let locked = false;
  for (const k of keys) {
    const r = map().get(k) ?? { fails: [], until: 0 };
    r.fails = r.fails.filter((t) => now - t < WINDOW).concat(now);
    if (r.fails.length >= MAX(k) && r.until < now) { r.until = now + LOCK; r.fails = []; locked = true; }
    map().set(k, r);
  }
  if (map().size > 10_000) for (const [k, r] of map()) if (r.until < now && !r.fails.some((t) => now - t < WINDOW)) map().delete(k);
  return locked;
}

export function clearFails(keys: string[]) { for (const k of keys) map().delete(k); }

/** Прост брояч „най-много n на минута“ (за /api/log). */
export function allow(key: string, perMinute: number): boolean {
  const now = Date.now(), r = map().get(key) ?? { fails: [], until: 0 };
  r.fails = r.fails.filter((t) => now - t < 60_000);
  if (r.fails.length >= perMinute) { map().set(key, r); return false; }
  r.fails.push(now); map().set(key, r);
  return true;
}

/** Адресът на клиента. Зад Apache proxy е първият в X-Forwarded-For. */
export async function clientIp(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
  } catch { return "local"; }
}
