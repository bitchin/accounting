import { test } from "node:test";
import assert from "node:assert/strict";
import { hasCompanyRole, canResetUserPassword, safeLocalPath } from "../src/lib/security-policy.ts";
import { signSession, readSession } from "../src/lib/session-token.ts";

test("правата се проверяват за конкретната фирма и операция", () => {
  const user = { roles: { a: "accountant", b: "viewer" } };
  assert.equal(hasCompanyRole(user, "a", "accountant"), true);
  assert.equal(hasCompanyRole(user, "b", "accountant"), false);
  assert.equal(hasCompanyRole(user, "b", "viewer"), true);
  assert.equal(hasCompanyRole(user, "c", "viewer"), false);
  assert.equal(hasCompanyRole({ admin: true, roles: {} }, "c", "owner"), true);
});

test("само главният собственик може да задава парола на потребител", () => {
  assert.equal(canResetUserPassword({ admin: false }), false);
  assert.equal(canResetUserPassword({ admin: true }), true);
});

test("пренасочването не приема външни адреси", () => {
  assert.equal(safeLocalPath("/payroll?x=1"), "/payroll?x=1");
  for (const s of ["//example.org", "/\\example.org", "/\t/example.org", "https://example.org"]) assert.equal(safeLocalPath(s), "/");
});

test("подписана сесия се отхвърля при подмяна или изтичане", async () => {
  const payload = { u: "test", v: 1, exp: Date.now() + 60_000 };
  const token = await signSession(payload, "secret");
  assert.deepEqual(await readSession(token, "secret"), payload);
  assert.equal(await readSession(token, "other-secret"), null);
  assert.equal(await readSession(await signSession({ ...payload, exp: Date.now() - 1 }, "secret"), "secret"), null);
});
