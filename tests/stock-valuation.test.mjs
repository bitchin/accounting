import { test } from "node:test";
import assert from "node:assert/strict";
import { inventorySurplusValue } from "../src/lib/stock-valuation.ts";

test("излишък се оценява по средна или обоснована ръчна единична цена", () => {
  assert.equal(inventorySurplusValue(3, 250, 900), 750);
  assert.equal(inventorySurplusValue(2.5, 0, 120), 300);
  assert.equal(inventorySurplusValue(2, 0), null);
  assert.equal(inventorySurplusValue(0.001, 0, 1), null);
  assert.equal(inventorySurplusValue(1, 0, NaN), null);
});
