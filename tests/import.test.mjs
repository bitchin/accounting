// Внос от друга програма: суми в левове се превръщат в евро.
import { test } from "node:test";
import assert from "node:assert/strict";
import { guessCurrency, validate } from "../src/lib/import-core.ts";

test("валутата на файла се познава по надписите и датите", () => {
  assert.equal(guessCurrency([["411", "1 955,83 лв."]]), "BGN");
  assert.equal(guessCurrency([["411", "1000,00 €"]]), "EUR");
  assert.equal(guessCurrency([["out", "0000000001", "15.06.2025"]]), "BGN");
  assert.equal(guessCurrency([["out", "0000000001", "15.06.2026"]]), "EUR");
});

test("начални салда в левове се превръщат в евро", () => {
  const map = { code: 0, name: 1, debit: 2, credit: 3 };
  const [r] = validate("opening", [["503", "Банка", "1955,83", "0"]], map, "BGN");
  assert.deepEqual(r.value, { code: "503", name: "Банка", debit: 100000, credit: 0 });
  const [e] = validate("opening", [["503", "Банка", "1955,83", "0"]], map, "EUR");
  assert.equal(e.value.debit, 195583);
});
