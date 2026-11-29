import { test } from "node:test";
import assert from "node:assert/strict";
import { calcLines, postingLines } from "../src/lib/invoice-lines.ts";

test("авансова фактура: Дт 411 / Кт 412 и 4532", () => {
  const l = calcLines([{ description: "Аванс", unit: "бр.", qty: 1, price: 50000, vat_rate: 20, vat_reason: null, category: "advance" }]);
  assert.deepEqual(postingLines("out", l), [["411", 60000, 0], ["412", 0, 50000], ["4532", 0, 10000]]);
});

test("окончателна фактура с приспаднат аванс: Дт 412, ДДС само върху разликата", () => {
  const l = calcLines([
    { description: "Машина", unit: "бр.", qty: 1, price: 200000, vat_rate: 20, vat_reason: null, category: "goods" },
    { description: "Приспадане на аванс", unit: "бр.", qty: 1, price: -50000, vat_rate: 20, vat_reason: null, category: "advance" },
  ]);
  assert.equal(l[1].net, -50000);
  assert.equal(l[1].vat, -10000);
  const p = postingLines("out", l);
  assert.deepEqual(p, [["411", 180000, 0], ["704", 0, 200000], ["412", 50000, 0], ["4532", 0, 30000]]);
});

test("отрицателна цена на обикновен ред остава положителна", () => {
  const l = calcLines([{ description: "x", unit: "бр.", qty: 1, price: -100, vat_rate: 20, vat_reason: null, category: "goods" }]);
  assert.equal(l[0].net, 100);
});
