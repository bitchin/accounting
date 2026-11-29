import { test } from "node:test";
import assert from "node:assert/strict";
import { thresholdState, VAT_THRESHOLD } from "../src/lib/vat-threshold.ts";

test("под 80% от прага е спокойно", () => {
  const s = thresholdState({ "2026-10": 1000000 }, "2026-11-29");
  assert.equal(s.level, "ok");
  assert.equal(s.turnover, 1000000);
});
test("над 80% предупреждава", () => {
  const m = {}; for (let i = 1; i <= 10; i++) m[`2026-${String(i).padStart(2, "0")}`] = 450000;
  assert.equal(thresholdState(m, "2026-11-29").level, "near");
});
test("над прага: срок 7 дни след края на месеца", () => {
  const s = thresholdState({ "2026-09": VAT_THRESHOLD + 100 }, "2026-11-29");
  assert.equal(s.level, "over");
  assert.equal(s.exceededMonth, "2026-09");
  assert.equal(s.deadline, "2026-10-07");
});
test("оборот по-стар от 12 месеца не се брои", () => {
  assert.equal(thresholdState({ "2025-06": VAT_THRESHOLD * 2 }, "2026-11-29").turnover, 0);
});
