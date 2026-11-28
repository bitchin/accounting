// Тестове за изчисляването на заплатите. Пускане: npm test
// Очакваните суми са сметнати на ръка по ставките в src/lib/payroll.ts. Ако счетоводител смени ставките, сменете и тук.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bornBefore1960, calcPay, computeMonth, ratesFor, ratesForPerson, workdaysBetween } from "../src/lib/payroll.ts";

const Y26 = ratesFor(2026, {});
const pay = (gross, person = {}) => calcPay(gross, { rates: ratesForPerson(Y26, person), max: Y26.maxInsurable, incomeTax: Y26.incomeTax });

test("родени след 1959: 2 000 € бруто", () => {
  const p = pay(200000);
  assert.equal(p.empDoo, 16760);   // 8,38%
  assert.equal(p.empDzpo, 4400);   // 2,2%
  assert.equal(p.empZo, 6400);     // 3,2%
  assert.equal(p.tax, 17244);      // 10% от (2000 - 275,60)
  assert.equal(p.net, 155196);
  assert.equal(p.erDoo, 21840);    // 10,92% (без ТЗПБ)
  assert.equal(p.erTzpb, 800);     // 0,4%
  assert.equal(p.erDzpo, 5600);
  assert.equal(p.erZo, 9600);
  assert.equal(p.erTotal, 37840);  // 18,92%
});

test("родени преди 1960: без ДЗПО, по-висока пенсионна вноска", () => {
  const p = pay(200000, { old: true });
  assert.equal(p.empDoo, 21160);   // 10,58%
  assert.equal(p.empDzpo, 0);
  assert.equal(p.erDoo, 27440);    // 13,72%
  assert.equal(p.erDzpo, 0);
  assert.equal(p.empTotal, 27560); // общо колкото при по-младите
  assert.equal(p.erTotal, 37840);
});

test("договор за управление: без безработица", () => {
  const R = ratesForPerson(Y26, { management: true });
  assert.equal(R.employee.doo, 0.0798);
  assert.equal(R.employer.doo, 0.1032);
});

test("ТЗПБ по фирма", () => {
  assert.equal(calcPay(200000, { rates: ratesForPerson(Y26, { tzpb: 0.011 }), max: Y26.maxInsurable }).erTzpb, 2200);
});

test("таван на осигурителния доход", () => {
  const p = pay(300000);
  assert.equal(p.base, Y26.maxInsurable);
  assert.equal(p.empDoo, Math.round(Y26.maxInsurable * 0.0838));
});

test("година на раждане от ЕГН", () => {
  assert.equal(bornBefore1960("5501011234"), true);   // 1955
  assert.equal(bornBefore1960("5912311234"), true);   // 1959
  assert.equal(bornBefore1960("6001011234"), false);  // 1960
  assert.equal(bornBefore1960("0541011234"), false);  // 2005 (месец + 40)
  assert.equal(bornBefore1960(""), false);
});

test("ставки по години и резервна година", () => {
  assert.equal(ratesFor(2025, {}).minWage, 55066);
  assert.equal(ratesFor(2026, {}).minWage, 62020);
  const r = ratesFor(2031, {});
  assert.equal(r.year, 2031);
  assert.equal(r.verified, false);
  assert.match(r.note, /2031/);
  const custom = { ...Y26, year: 2027, maxInsurable: 250000 };
  assert.equal(ratesFor(2027, { 2027: custom }).maxInsurable, 250000);
});

test("работни дни: ноември 2026 = 21, май 2026 с празниците", () => {
  assert.equal(workdaysBetween("2026-11-01", "2026-11-30"), 21);
  // 1, 6 и 25 май (24-ти е неделя) са почивни
  assert.equal(workdaysBetween("2026-05-01", "2026-05-31"), 18);
});

const emp = { id: 1, name: "Иван", egn: "8501011234", gross: 200000, start_date: "2026-01-01", prior_months: 0, class_pct: 0.6, contract_type: "labour" };

test("пълен месец", () => {
  const [l] = computeMonth([emp], [], 2026, 11, [], { rates: Y26, tzpb: 0.004 });
  assert.equal(l.workdays, 21);
  assert.equal(l.worked, 21);
  assert.equal(l.gross, 200000);
  assert.equal(l.erDoo, 21840);
  assert.equal(l.old, false);
});

test("неплатен отпуск намалява брутото", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "unpaid", date_from: "2026-11-02", date_to: "2026-11-06" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.unpaid, 5);
  assert.equal(l.gross, Math.round(200000 - (200000 / 21) * 5));
});

test("платен отпуск по средно възнаграждение (чл. 177 КТ)", () => {
  const leave = [{ employee_id: 1, kind: "paid", date_from: "2026-11-02", date_to: "2026-11-06" }];
  const [l] = computeMonth([emp], leave, 2026, 11, [], { rates: Y26, avgDaily: new Map([[1, 12000]]) });
  assert.equal(l.leaveAdj, Math.round((12000 - 200000 / 21) * 5));
  assert.equal(l.gross, 200000 + l.leaveAdj);
  // по-ниско средно (напр. след увеличение на заплатата): остава текущата дневна ставка
  const [l2] = computeMonth([emp], leave, 2026, 11, [], { rates: Y26, avgDaily: new Map([[1, 5000]]) });
  assert.equal(l2.leaveAdj, 0);
  assert.equal(l2.gross, 200000);
});

test("болничен: 3 дни от фирмата по 70%, останалите от НОИ", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-06" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.sick, 5);
  assert.equal(l.sickEmployer, Math.round((200000 / 21) * 0.7 * 3));
  assert.equal(l.sickNoi, 2);
});

test("роден преди 1960 г. в месечното изчисление", () => {
  const [l] = computeMonth([{ ...emp, egn: "5501011234" }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(l.old, true);
  assert.equal(l.empDzpo, 0);
  assert.equal(l.empDoo, 21160);
});
