import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleKey } from "../src/lib/bank-rules.ts";

test("ключът е по IBAN, ако има", () => {
  assert.equal(ruleKey({ iban: "bg80 bnbg 9661 1020 3456 78", counterparty: "Х" }), "iban:BG80BNBG96611020345678");
});
test("без IBAN ключът е по името без правната форма", () => {
  assert.equal(ruleKey({ iban: "", counterparty: "Софийска вода АД" }), "name:софийска вода");
  assert.equal(ruleKey({ iban: "", counterparty: "Софийска  вода, АД" }), "name:софийска вода");
});
test("твърде кратко име не дава правило", () => {
  assert.equal(ruleKey({ iban: "", counterparty: "ЕТ" }), "");
});
