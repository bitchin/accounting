// A pending reservation is intentionally retained after an interruption: the operation may have succeeded.
type Query = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function reserveIdempotency(db: Query, keyId: number, key: string, hash: string) {
  const inserted = await db.query("insert into api_idem (key_id, idem, req_hash, status, body) values ($1,$2,$3,0,'null'::jsonb) on conflict do nothing returning key_id", [keyId, key, hash]);
  if (inserted.rows.length) return { kind: "reserved" as const };
  const row = (await db.query("select req_hash, status, body from api_idem where key_id=$1 and idem=$2", [keyId, key])).rows[0];
  if (!row) throw new Error("Idempotency reservation disappeared");
  if (row.req_hash !== hash) return { kind: "mismatch" as const };
  if (row.status === 0) return { kind: "pending" as const };
  return { kind: "replay" as const, status: row.status as number, body: row.body as unknown };
}

export async function finishIdempotency(db: Query, keyId: number, key: string, status: number, body: string) {
  await db.query("update api_idem set status=$3, body=$4::jsonb where key_id=$1 and idem=$2 and status=0", [keyId, key, status, body]);
}
