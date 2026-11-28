import type { PGlite } from "@electric-sql/pglite";

/** Remove replay history only if the corresponding revoked key was actually removed. */
export async function deleteRevokedApiKey(pg: PGlite, id: number) {
  return pg.transaction(async (t) => {
    const removed = await t.query("delete from api_keys where id=$1 and revoked_at is not null returning id", [id]);
    if (!removed.rows.length) return false;
    await t.query("delete from api_idem where key_id=$1", [id]);
    return true;
  });
}
