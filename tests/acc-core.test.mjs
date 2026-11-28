// Тестове за сторно, прехвърляне и проверки на салдата (src/lib/acc-core.ts). Пускане: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { balanced, balanceIssues, negativeDays, stornoLines, transferLines } from "../src/lib/acc-core.ts";

const entry = [{ account: "602", debit: 10000, credit: 0 }, { account: "4531", debit: 2000, credit: 0 }, { account: "401", debit: 0, credit: 12000 }];

test("червено сторно: същите страни с минус, сборът с оригинала е нула", () => {
  const s = stornoLines(entry, "red");
  assert.deepEqual(s, [["602", -10000, 0], ["4531", -2000, 0], ["401", 0, -12000]]);
  assert.ok(balanced(s));
  for (const acc of ["602", "4531", "401"]) {
    const o = entry.find((l) => l.account === acc), r = s.find((l) => l[0] === acc);
    assert.equal(o.debit - o.credit + r[1] - r[2], 0);
  }
});

test("обратен запис: разменени страни, положителни суми", () => {
  const s = stornoLines(entry, "black");
  assert.deepEqual(s, [["602", 0, 10000], ["4531", 0, 2000], ["401", 12000, 0]]);
  assert.ok(s.every((l) => l[1] >= 0 && l[2] >= 0));
  assert.ok(balanced(s));
});

test("прехвърляне на салдо", () => {
  assert.deepEqual(transferLines("602", "6021", 5000), [["6021", 5000, 0], ["602", 0, 5000]]);
  assert.deepEqual(transferLines("411", "412", -300), [["411", 300, 0], ["412", 0, 300]]);
  assert.deepEqual(transferLines("602", "6021", 0), []);
});

test("салда от неправилната страна", () => {
  const r = balanceIssues([
    { code: "501", name: "Каса", balance: -100 },
    { code: "503", name: "Банка", balance: 500 },
    { code: "411", name: "Клиенти", balance: -50 },
    { code: "401", name: "Доставчици", balance: -900 },
    { code: "421", name: "Персонал", balance: 10 },
    { code: "121", name: "Загуба", balance: 400 },
    { code: "101", name: "Капитал", balance: 400 },
  ]);
  assert.deepEqual(r.map((i) => [i.code, i.level]), [["501", "err"], ["411", "info"], ["421", "warn"], ["101", "warn"]]);
});

test("дни с каса на минус", () => {
  const d = negativeDays(1000, [{ date: "2026-01-02", amount: -1500 }, { date: "2026-01-02", amount: 200 }, { date: "2026-01-03", amount: 400 }, { date: "2026-01-01", amount: 100 }]);
  assert.deepEqual(d, [{ date: "2026-01-02", balance: -200 }]);
});
