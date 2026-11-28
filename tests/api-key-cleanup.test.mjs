import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { deleteRevokedApiKey } from "../src/lib/api-key-cleanup.ts";

test("активен API ключ не губи историята за повторяеми заявки при опит за изтриване", async () => {
  const pg = new PGlite();
  try {
    await pg.exec("create table api_keys (id int primary key, revoked_at timestamptz); create table api_idem (key_id int, idem text); insert into api_keys values (1,null),(2,now()); insert into api_idem values (1,'a'),(2,'b')");
    assert.equal(await deleteRevokedApiKey(pg, 1), false);
    assert.equal((await pg.query("select count(*)::int n from api_idem where key_id=1")).rows[0].n, 1);
    assert.equal(await deleteRevokedApiKey(pg, 2), true);
    assert.equal((await pg.query("select count(*)::int n from api_idem where key_id=2")).rows[0].n, 0);
    assert.equal((await pg.query("select count(*)::int n from api_keys where id=1")).rows[0].n, 1);
  } finally { await pg.close(); }
});
