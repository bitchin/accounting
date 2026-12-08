// Тестове за сметките по отчет от касов апарат (src/lib/fiscal.ts). Пускане: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { fiscalProblems, fiscalTotals, zeroGroups } from "../src/lib/fiscal.ts";

const g = (o) => ({ ...zeroGroups(), ...o });
// периодичен отчет за ноември 2026: група Б, оборот 36 460,08 / ДДС 6 077,51, сторно 265,46 / 44,25
const nov = { turnover: g({ b: 3646008 }), vat: g({ b: 607751 }), sTurnover: g({ b: 26546 }), sVat: g({ b: 4425 }), invoicedBase: 0, invoicedVat: 0, card: 0 };

test("сторното се изважда; основа = оборот − ДДС", () => {
  const t = fiscalTotals(nov);
  assert.equal(t.total, 3619462);
  assert.equal(t.vat, 603326);
  assert.equal(t.base, 3016136);
  assert.equal(t.base20, 3016136);
  assert.equal(t.cash, 3619462);
  assert.deepEqual(fiscalProblems(nov, { from: "2026-11-01", to: "2026-11-30" }), []);
});

test("платеното с карта отива в банката; фактурираното се изважда от 20%", () => {
  const t = fiscalTotals({ ...nov, card: 1000000, invoicedBase: 100000, invoicedVat: 20000 });
  assert.equal(t.base20, 2916136);
  assert.equal(t.vat20, 583326);
  assert.equal(t.total, 3499462);
  assert.equal(t.cash, 2499462);
  assert.equal(t.card, 1000000);
});

test("групи А (освободени) и Г (9%) отиват в своите клетки", () => {
  const t = fiscalTotals({ ...nov, turnover: g({ a: 5000, g: 10900 }), vat: g({ g: 900 }), sTurnover: g({}), sVat: g({}) });
  assert.equal(t.exempt, 5000);
  assert.equal(t.base9, 10000);
  assert.equal(t.vat9, 900);
  assert.equal(t.base20, 0);
});

test("проверки: период в два месеца, грешен ДДС, карта над сумата", () => {
  assert.match(fiscalProblems(nov, { from: "2026-10-25", to: "2026-11-30" })[0], /един месец/);
  assert.match(fiscalProblems({ ...nov, vat: g({ b: 500000 }) }, { from: "2026-11-01", to: "2026-11-30" }).join(" "), /не отговаря/);
  assert.match(fiscalProblems({ ...nov, card: 9999999 }, { from: "2026-11-01", to: "2026-11-30" }).join(" "), /карта/);
});
