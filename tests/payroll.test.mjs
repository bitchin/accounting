// Тестове за изчисляването на заплатите. Пускане: npm test
// Очакваните суми са сметнати на ръка по ставките в src/lib/payroll.ts. Ако счетоводител смени ставките, сменете и тук.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bornBefore1960, calcPay, computeMonth, ratesFor, ratesForPerson, sickEpisodeStarts, workdaysBetween } from "../src/lib/payroll.ts";

const Y26 = ratesFor(2026, {}, 11);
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

test("осигурителен таван се променя през август 2026 и фирмената настройка има предимство", () => {
  assert.equal(ratesFor(2026, {}, 7).maxInsurable, 211164);
  assert.equal(ratesFor(2026, {}, 8).maxInsurable, 230000);
  const custom = { ...Y26, maxInsurable: 225000 };
  assert.equal(ratesFor(2026, { 2026: custom }, 8).maxInsurable, 225000);
  const [july] = computeMonth([{ ...emp, gross: 240000 }], [], 2026, 7);
  const [august] = computeMonth([{ ...emp, gross: 240000 }], [], 2026, 8);
  assert.equal(july.base, 211164);
  assert.equal(august.base, 230000);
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

test("болничен: 2 дни от фирмата по 70%, останалите от НОИ", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-06" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.sick, 5);
  assert.equal(l.sickEmployer, Math.round((200000 / 21) * 0.7 * 2));
  assert.equal(l.sickNoi, 3);
  assert.equal(l.base, l.gross + l.sickEmployer);
  assert.equal(l.empDoo, Math.round(l.base * Y26.std.employee.doo));
  assert.equal(l.net, l.gross + l.sickEmployer - l.empTotal - l.tax);
  assert.equal(l.healthLeaveBase, Math.round(62020 * 3 / 21));
  assert.equal(l.healthLeaveContribution, Math.round(l.healthLeaveBase * 0.048));
  assert.equal(l.erZo, Math.round(l.base * 0.048) + l.healthLeaveContribution);
});

test("здравната основа за болничен през юли 2026 използва минимума преди август", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "sick", date_from: "2026-07-06", date_to: "2026-07-10" }], 2026, 7, [], { rates: Y26 });
  assert.equal(l.healthLeaveBase, Math.round(55066 * 3 / l.workdays));
});

test("здравна вноска при отпуск за дете е за работодателя и не се удържа от нетото", () => {
  const leaves = [{ employee_id: 1, kind: "child", sick_reason: "отглеждане на дете до 2 г. (чл. 164)", date_from: "2026-11-01", date_to: "2026-11-30" }];
  const [l] = computeMonth([emp], leaves, 2026, 11, [], { rates: Y26 });
  assert.equal(l.healthLeaveBase, 62020);
  assert.equal(l.healthLeaveContribution, 2977);
  assert.equal(l.empZo, 0);
  assert.equal(l.erZo, 2977);
  assert.equal(l.cost, 2977);
});

test("роден преди 1960 г. в месечното изчисление", () => {
  const [l] = computeMonth([{ ...emp, egn: "5501011234" }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(l.old, true);
  assert.equal(l.empDzpo, 0);
  assert.equal(l.empDoo, 21160);
});

// ---- видове отсъствия, МОД, отпуск по години, окончателен разчет ----
import { leaveBalance, entitledFor } from "../src/lib/leave-balance.ts";
import { suggestSettlement } from "../src/lib/final-settlement.ts";

test("болничен при трудова злополука: НОИ плаща от първия ден", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "sick", sick_reason: "трудова злополука", date_from: "2026-11-02", date_to: "2026-11-06" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.sick, 5);
  assert.equal(l.sickEmployer, 0);
  assert.equal(l.sickNoi, 5);
});

test("болничен от предходния месец и два отделни периода", () => {
  // лист от 29.10 (чт) до 04.11: 29 и 30.10 са в октомври, в ноември остава 1 ден за сметка на фирмата (02.11)
  const lv = [{ employee_id: 1, kind: "sick", sick_reason: "общо заболяване", date_from: "2026-10-29", date_to: "2026-11-04" }];
  const [l] = computeMonth([emp], lv, 2026, 11, [], { rates: Y26 });
  assert.equal(l.sick, 3);
  assert.equal(l.sickEmployer, 0);
  // два листа в един месец: по 3 дни за всеки
  const two = [{ employee_id: 1, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-04" }, { employee_id: 1, kind: "sick", date_from: "2026-11-16", date_to: "2026-11-20" }];
  const [l2] = computeMonth([emp], two, 2026, 11, [], { rates: Y26 });
  assert.equal(l2.sickNoi, 4);
  assert.equal(l2.sickEmployer, Math.round((200000 / 21) * 0.7 * 4));
});

test("продължение на болничен не започва нов период за работодателя", () => {
  const lv = [{ employee_id: 1, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-04" }, { employee_id: 1, kind: "sick", date_from: "2026-11-05", date_to: "2026-11-06" }];
  const [l] = computeMonth([emp], lv, 2026, 11, [], { rates: Y26 });
  assert.equal(l.sickNoi, 3);
  assert.equal(l.sickEmployer, Math.round((200000 / 21) * 0.7 * 2));
});

test("непрекъснатите периоди са независими за всеки служител и работят при неподредени листове", () => {
  const first = { employee_id: 1, kind: "sick", date_from: "2026-10-29", date_to: "2026-11-01" };
  const next = { employee_id: 1, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-05" };
  const other = { employee_id: 2, kind: "sick", date_from: "2026-11-02", date_to: "2026-11-05" };
  const starts = sickEpisodeStarts([next, other, first]);
  assert.equal(starts.get(next), "2026-10-29");
  assert.equal(starts.get(other), "2026-11-02");
});

test("отпуск за дете: без заплата за дните, в отделно поле", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "child", date_from: "2026-11-01", date_to: "2026-11-30" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.child, 21);
  assert.equal(l.worked, 0);
  assert.equal(l.gross, 0);
  assert.equal(l.base, 0);
});

test("друг платен отпуск (чл. 157) се плаща като отработено", () => {
  const [l] = computeMonth([emp], [{ employee_id: 1, kind: "other_paid", date_from: "2026-11-02", date_to: "2026-11-03" }], 2026, 11, [], { rates: Y26 });
  assert.equal(l.otherPaid, 2);
  assert.equal(l.gross, 200000);
  assert.equal(l.worked, 19);
});

test("неплатен отпуск над 30 дни в годината не се зачита за стаж", () => {
  const lv = [{ employee_id: 1, kind: "unpaid", date_from: "2026-09-01", date_to: "2026-10-30" }, { employee_id: 1, kind: "unpaid", date_from: "2026-11-02", date_to: "2026-11-06" }];
  const [l] = computeMonth([emp], lv, 2026, 11, [], { rates: Y26 });
  assert.equal(l.unpaid, 5);
  assert.equal(l.unpaidStaj, 0);
});

test("МОД: осигуровки поне върху минималния доход за групата", () => {
  const low = { ...emp, gross: 70000, nkpd: "7212" };
  const Y = { ...Y26, mod: { "7": 90000 } };
  const [l] = computeMonth([low], [], 2026, 11, [], { rates: Y });
  assert.equal(l.gross, 70000);
  assert.equal(l.base, 90000);
  assert.equal(l.modFloor, 90000);
  assert.equal(l.empDoo, Math.round(90000 * 0.0838));
  // данъкът е върху брутото минус реално удържаните осигуровки
  assert.equal(l.tax, Math.round((70000 - l.empTotal) * 0.1));
  // половин месец неплатен: МОД пропорционално на дните с вноски
  const [h] = computeMonth([low], [{ employee_id: 1, kind: "unpaid", date_from: "2026-11-16", date_to: "2026-11-30" }], 2026, 11, [], { rates: Y });
  assert.equal(h.modFloor, Math.round((90000 * h.worked) / 21));
  // без МОД за групата: поне минималната заплата
  const [m] = computeMonth([{ ...low, gross: 60000 }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(m.base, Y26.minWage);
  assert.ok(m.warn?.includes("под минималната"));
  // при 4 часа заплатата може да е половин МРЗ без предупреждение
  const [p] = computeMonth([{ ...low, gross: 31010, hours: 4 }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(p.warn, undefined);
});

test("отпуск по години: пропорционално, първо най-старата година, давност", () => {
  const e = { start_date: "2024-07-01", leave_per_year: 20 };
  assert.equal(entitledFor(e, 2024), 10);
  assert.equal(entitledFor(e, 2025), 20);
  const taken = [{ date_from: "2025-08-04", date_to: "2025-08-15" }]; // 10 работни дни
  const b = leaveBalance(e, taken, "2026-11-30");
  assert.deepEqual(b.years.map((r) => [r.year, r.used, r.left]), [[2024, 10, 0], [2025, 0, 20], [2026, 0, 20]]);
  assert.equal(b.left, 40);
  // година 2024 се погасява след 31.12.2026
  const b2 = leaveBalance({ start_date: "2024-01-01", leave_per_year: 20 }, [], "2027-01-05");
  assert.equal(b2.expired, 20);
  assert.equal(b2.left, 60); // 2025, 2026 и полагаемият за 2027 г.
  // въведен остатък отпреди програмата
  const b3 = leaveBalance({ start_date: "2026-01-01", leave_per_year: 20, leave_carry: 5, leave_carry_year: 2025 }, [], "2026-06-30");
  assert.equal(b3.left, 25);
});

test("окончателен разчет: предложени суми", () => {
  const s = suggestSettlement({ unusedDays: 7, avgDaily: 10000, gross: 200000, yearsHere: 12, reason: "328" });
  assert.equal(s["224"], 70000);
  assert.equal(s["222-1"], 200000);
  assert.equal(s["222-3"], 1200000);
});

import { garnishLimit, splitGarnish, tripCost } from "../src/lib/payroll-more.ts";
test("запор по чл. 446 ГПК", () => {
  const mw = 62020;
  assert.equal(garnishLimit(50000, mw, false), 5000);            // до МРЗ: 1/10
  assert.equal(garnishLimit(50000, mw, true), 2500);             // с деца: 1/20
  assert.equal(garnishLimit(100000, mw, false), 33333);          // до 2 МРЗ: 1/3
  assert.equal(garnishLimit(200000, mw, false), 100000);         // до 4 МРЗ: 1/2
  assert.equal(garnishLimit(300000, mw, false), 300000 - 4 * mw + 4 * mw / 2); // над 4 МРЗ
  const list = [
    { id: 1, kind: "alimony", monthly: 20000, total: 0, withheld: 0, active: true, received: "2026-01-01", children: false },
    { id: 2, kind: "general", monthly: 0, total: 10000, withheld: 0, active: true, received: "2026-02-01", children: false },
    { id: 3, kind: "general", monthly: 0, total: 99999, withheld: 0, active: true, received: "2026-03-01", children: false },
  ];
  // нетно 1 200 €: издръжка 200 €, остават 1 000 € -> лимит 1/3 = 333,33 €; първият запор взема 100 €, вторият 233,33 €
  assert.deepEqual(splitGarnish(120000, mw, list), [{ id: 1, amount: 20000 }, { id: 2, amount: 10000 }, { id: 3, amount: 23333 }]);
});
test("командировка: дневни и общо", () => {
  assert.deepEqual(tripCost({ days: 3, daily_rate: 2045, lodging: 12000, travel: 5000, other: 0 }), { perDiem: 6135, total: 23135 });
});
test("ТЕЛК: месечно облекчение намалява данъка", () => {
  const [l] = computeMonth([{ ...emp, telk_from: "2025-01-01" }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(l.telkRelief, 33745);
  assert.equal(l.tax, Math.round((200000 - l.empTotal - 33745) * 0.1));
  const [n] = computeMonth([{ ...emp, telk_from: "2025-01-01", telk_to: "2026-10-31" }], [], 2026, 11, [], { rates: Y26 });
  assert.equal(n.telkRelief, 0);
});
