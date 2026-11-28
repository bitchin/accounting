import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { swapDatabaseDirectory } from "../src/lib/backup-swap.ts";

test("PGlite архив се възстановява, а предишните данни се запазват", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "accounting-backup-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "pgdata"), prepared = path.join(root, "prepared"), previous = path.join(root, "previous");
  let db = new PGlite(dir);
  await db.exec("create table settings (value text); insert into settings values ('archived')");
  const archive = await db.dumpDataDir("gzip");
  await db.exec("update settings set value = 'current'");
  await db.close();
  db = new PGlite(prepared, { loadDataDir: archive });
  assert.equal((await db.query("select value from settings")).rows[0].value, "archived");
  await db.close();
  await swapDatabaseDirectory(dir, prepared, previous, async () => {
    db = new PGlite(dir);
    assert.equal((await db.query("select value from settings")).rows[0].value, "archived");
    await db.close();
  });
  db = new PGlite(previous);
  assert.equal((await db.query("select value from settings")).rows[0].value, "current");
  await db.close();
});

test("неуспешно отваряне връща предишната база и запазва подготвеното копие", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "accounting-backup-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "pgdata"), prepared = path.join(root, "prepared"), previous = path.join(root, "previous");
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "value"), "current");
  fs.mkdirSync(prepared); fs.writeFileSync(path.join(prepared, "value"), "archive");
  await assert.rejects(swapDatabaseDirectory(dir, prepared, previous, async () => { throw new Error("open failed"); }), /open failed/);
  assert.equal(fs.readFileSync(path.join(dir, "value"), "utf8"), "current");
  assert.equal(fs.readFileSync(path.join(prepared, "value"), "utf8"), "archive");
  assert.equal(fs.existsSync(previous), false);
});

test("липсващо подготвено копие не измества текущата база", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "accounting-backup-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "pgdata");
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "value"), "current");
  await assert.rejects(swapDatabaseDirectory(dir, path.join(root, "missing"), path.join(root, "previous"), async () => {}));
  assert.equal(fs.readFileSync(path.join(dir, "value"), "utf8"), "current");
});
