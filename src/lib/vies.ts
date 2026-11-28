// Проверка на ДДС номер в системата VIES на ЕС (REST API), с кеш и резервна проверка на формата
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { checkVatNo } from "./validate";

type Q = PGlite | Transaction;

const ready = new WeakSet<object>();
export async function ensureVies(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(`create table if not exists vies_checks (vat_no text primary key, valid boolean, name text, address text, status text not null, message text, checked_at timestamptz default now())`);
  ready.add(pg);
}

export const EU_CODES = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES", "FI", "FR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK", "XI"];

export type ViesResult = {
  vat: string; status: "valid" | "invalid" | "unavailable" | "format";
  valid: boolean | null; name: string | null; address: string | null; message: string; checked_at: string;
};

/** Нормализира номер: без интервали и точки, гръцкият префикс GR → EL. */
export function normVat(raw: string) {
  let v = raw.replace(/[\s.\-]/g, "").toUpperCase();
  if (v.startsWith("GR")) v = "EL" + v.slice(2);
  return v;
}

const clean = (s: unknown) => { const t = String(s ?? "").trim(); return t && t !== "---" ? t.replace(/\s*\n\s*/g, ", ") : null; };

/** Пита VIES. При липса на връзка или недостъпна държава връща status "unavailable" и проверява само формата. */
export async function queryVies(raw: string, timeoutMs = 8000): Promise<ViesResult> {
  const vat = normVat(raw);
  const now = new Date().toISOString();
  const fmt = checkVatNo(vat.startsWith("EL") ? "GR" + vat.slice(2) : vat);
  if (fmt || !EU_CODES.includes(vat.slice(0, 2)))
    return { vat, status: "format", valid: false, name: null, address: null, message: fmt ?? "Кодът на държавата не е от ЕС.", checked_at: now };
  const url = `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${vat.slice(0, 2)}/vat/${encodeURIComponent(vat.slice(2))}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { isValid?: boolean; valid?: boolean; userError?: string; name?: string; address?: string };
    const err = j.userError ?? "";
    if (err && !["VALID", "INVALID"].includes(err))
      return { vat, status: "unavailable", valid: null, name: null, address: null, message: `Системата на държавата не отговаря (${err}). Форматът е верен. Опитайте пак по-късно.`, checked_at: now };
    const valid = !!(j.isValid ?? j.valid);
    return { vat, status: valid ? "valid" : "invalid", valid, name: clean(j.name), address: clean(j.address), message: valid ? "Номерът е активен във VIES." : "Номерът НЕ е активен във VIES. Продажбата не може да е ВОД с 0% ДДС.", checked_at: now };
  } catch (e) {
    return { vat, status: "unavailable", valid: null, name: null, address: null, message: `Няма връзка с VIES (${(e as Error).name === "TimeoutError" ? "изтече времето" : (e as Error).message}). Форматът на номера е верен.`, checked_at: now };
  }
}

export async function saveVies(pg: Q, r: ViesResult) {
  await ensureVies(pg);
  if (r.status === "unavailable") return; // кешираме само окончателни отговори
  await pg.query(`insert into vies_checks (vat_no, valid, name, address, status, message, checked_at) values ($1,$2,$3,$4,$5,$6,now())
    on conflict (vat_no) do update set valid=excluded.valid, name=excluded.name, address=excluded.address, status=excluded.status, message=excluded.message, checked_at=now()`,
    [r.vat, r.valid, r.name, r.address, r.status, r.message]);
}

export async function cachedVies(pg: Q, raw: string): Promise<ViesResult | null> {
  await ensureVies(pg);
  const r = (await pg.query<ViesResult & { vat_no: string }>("select vat_no, valid, name, address, status, message, checked_at::text from vies_checks where vat_no=$1", [normVat(raw)])).rows[0];
  return r ? { ...r, vat: r.vat_no } : null;
}
