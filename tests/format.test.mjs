import { test } from "node:test";
import assert from "node:assert/strict";
import { amount, money } from "../src/lib/format.ts";

test("сумите използват интервал за хилядите и точка за десетичната част", () => {
  assert.equal(amount(813920), "8 139.20");
  assert.equal(money(813920), "8 139.20 €");
  assert.equal(money(-123456789), "-1 234 567.89 €");
  assert.equal(money(0), "0.00 €");
});
