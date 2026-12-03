import { test } from "node:test";
import assert from "node:assert/strict";
import { grossUnitFromNet, netUnitFromGross } from "../src/lib/vat-inclusive-price.ts";

test("единичната цена с ДДС се преобразува в цена без ДДС", () => {
  assert.equal(netUnitFromGross(12000, 20), 10000);
  assert.equal(grossUnitFromNet(10000, 20), 12000);
  assert.equal(netUnitFromGross(10900, 9), 10000);
  assert.equal(netUnitFromGross(10000, 0), 10000);
  assert.equal(netUnitFromGross(-12000, 20), -10000);
});

test("някои цени с ДДС не могат да се представят точно с цена без ДДС до цент", () => {
  const net = netUnitFromGross(3, 20);
  assert.equal(net, 3);
  assert.equal(grossUnitFromNet(net, 20), 4);
});
