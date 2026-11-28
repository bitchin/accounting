import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { reserveIdempotency, finishIdempotency } from "../src/lib/api-idempotency.ts";

test("едновременни заявки резервират ключа само веднъж и повтарят резултата", async () => {
  const db = new PGlite();
  try {
    await db.exec("create table api_idem (key_id int, idem text, req_hash text, status int, body jsonb, primary key (key_id, idem))");
    const results = await Promise.all(Array.from({ length: 8 }, () => reserveIdempotency(db, 1, "order", "hash")));
    assert.equal(results.filter((r) => r.kind === "reserved").length, 1);
    assert.equal(results.filter((r) => r.kind === "pending").length, 7);
    assert.equal((await reserveIdempotency(db, 1, "order", "other")).kind, "mismatch");
    await finishIdempotency(db, 1, "order", 201, JSON.stringify({ invoice: 42 }));
    assert.deepEqual(await reserveIdempotency(db, 1, "order", "hash"), { kind: "replay", status: 201, body: { invoice: 42 } });
    assert.equal((await reserveIdempotency(db, 2, "order", "hash")).kind, "reserved");
  } finally { await db.close(); }
});
