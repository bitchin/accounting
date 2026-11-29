import test from "node:test";
import assert from "node:assert/strict";
import { moduleOf, deniedModule } from "../src/lib/modules.ts";
test("раздели", () => {
  assert.equal(moduleOf("/invoices/new"), "sales");
  assert.equal(moduleOf("/payroll/rates"), "payroll");
  assert.equal(moduleOf("/users"), null);
  assert.equal(deniedModule("/bank/5", ["money"]), "money");
  assert.equal(deniedModule("/bank/5", ["stock"]), null);
  assert.equal(deniedModule("/", ["money"]), null);
});
