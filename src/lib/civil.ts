// Граждански договор (договор за услуга): 25% нормативно признати разходи (чл. 29 ЗДДФЛ).
// Осигуряване само за пенсия, ДЗПО и здравно, ако лицето подлежи (чл. 4, ал. 3, т. 5 КСО). Ставките са примерни.
import { RATES } from "./payroll";

export const CIVIL = {
  normCosts: 0.25,
  employee: { pension: 0.0658, dzpo: 0.022, zo: 0.032 },
  employer: { pension: 0.0822, dzpo: 0.028, zo: 0.048 },
};

export function calcCivil(amount: number, insured: boolean) {
  const r = Math.round;
  const taxable = r(amount * (1 - CIVIL.normCosts));
  const base = insured ? Math.min(taxable, RATES.maxInsurable) : 0;
  const empPension = r(base * CIVIL.employee.pension), empDzpo = r(base * CIVIL.employee.dzpo), empZo = r(base * CIVIL.employee.zo);
  const empTotal = empPension + empDzpo + empZo;
  const tax = r((taxable - empTotal) * RATES.incomeTax);
  const erPension = r(base * CIVIL.employer.pension), erDzpo = r(base * CIVIL.employer.dzpo), erZo = r(base * CIVIL.employer.zo);
  const erTotal = erPension + erDzpo + erZo;
  return { amount, taxable, base, empPension, empDzpo, empZo, empTotal, tax, net: amount - empTotal - tax, erPension, erDzpo, erZo, erTotal, cost: amount + erTotal };
}
