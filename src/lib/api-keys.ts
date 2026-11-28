import "server-only";
// Ключове за API: всяка фирма има свои ключове. Ключът съдържа номера на фирмата, а в базата пазим само SHA-256 от него.
import { createHash, randomBytes } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { dbFor, listCompanies } from "./db";
import { ensureEinvoice } from "./einvoice-db";

export type ApiScope = "read" | "write";
export type ApiKey = { id: number; name: string; prefix: string; scope: ApiScope; created_at: string; created_by: string | null; last_used_at: string | null; uses: number; revoked_at: string | null };

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Нов ключ. Пълният ключ се показва само веднъж. Формат: ak_<фирма>_<48 шестнадесетични знака>. */
export async function createApiKey(pg: PGlite, companyId: string, name: string, scope: ApiScope, by: string | null) {
  await ensureEinvoice(pg);
  const key = `ak_${companyId}_${randomBytes(24).toString("hex")}`;
  const prefix = key.slice(0, key.length - 40) + "…" + key.slice(-4);
  const id = (await pg.query<{ id: number }>("insert into api_keys (name, prefix, hash, scope, created_by) values ($1,$2,$3,$4,$5) returning id", [name, prefix, hash(key), scope, by])).rows[0].id;
  return { id, key };
}

export async function listApiKeys(pg: PGlite): Promise<ApiKey[]> {
  await ensureEinvoice(pg);
  return (await pg.query<ApiKey>(`select id, name, prefix, scope, to_char(created_at, 'YYYY-MM-DD HH24:MI') created_at, created_by,
    to_char(last_used_at, 'YYYY-MM-DD HH24:MI') last_used_at, uses, to_char(revoked_at, 'YYYY-MM-DD HH24:MI') revoked_at from api_keys order by revoked_at nulls first, id desc`)).rows;
}

/** Проверява ключа от заглавката. Връща фирмата, базата и ключа, или null. */
export async function verifyApiKey(raw: string | null | undefined): Promise<{ companyId: string; pg: PGlite; key: ApiKey } | null> {
  const key = (raw ?? "").trim();
  const m = /^ak_([a-z0-9-]{1,40})_[0-9a-f]{48}$/.exec(key);
  if (!m) return null;
  const companyId = m[1];
  if (!listCompanies().some((c) => c.id === companyId)) return null;
  const pg = await dbFor(companyId);
  await ensureEinvoice(pg);
  const row = (await pg.query<ApiKey>("select id, name, prefix, scope, created_at::text, created_by, last_used_at::text, uses, revoked_at::text from api_keys where hash=$1", [hash(key)])).rows[0];
  if (!row || row.revoked_at) return null;
  await pg.query("update api_keys set last_used_at=now(), uses=uses+1 where id=$1", [row.id]);
  return { companyId, pg, key: row };
}
