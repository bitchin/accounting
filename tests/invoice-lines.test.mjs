import { test } from "node:test";
import assert from "node:assert/strict";
import { calcLines, postingLines } from "../src/lib/invoice-lines.ts";

test("пълно кредитно известие обръща точно основата, ДДС и счетоводните записи", () => {
  const input = [{ description: "Стока", unit: "бр.", qty: 1, price: 50, vat_rate: 9, vat_reason: null, category: "" }];
  const invoice = calcLines(input), credit = calcLines(input, -1);
  assert.equal(invoice[0].vat, 5);
  assert.equal(credit[0].vat, -5);
  const original = postingLines("out", invoice), reversal = postingLines("out", credit);
  for (const [account, debit, creditAmount] of original) {
    const line = reversal.find(([a]) => a === account);
    assert.ok(line);
    assert.equal(line[1], creditAmount);
    assert.equal(line[2], debit);
  }
});
