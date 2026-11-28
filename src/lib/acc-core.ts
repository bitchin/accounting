// Чисти функции за инструментите на счетоводителя (сторно, проверки на салдата).
// Без връзка с базата, за да се тестват направо с node (npm test).

export type Ln = { account: string; debit: number; credit: number };

/**
 * Сторно на запис.
 * „red“ (червено сторно): същите сметки и страни с отрицателни суми; оборотите се връщат, все едно записът не е бил.
 * „black“ (обратен запис): сметките са разменени (дебитът става кредит), сумите са положителни; оборотите растат.
 */
export type StornoMode = "red" | "black";
export function stornoLines(lines: Ln[], mode: StornoMode): [string, number, number][] {
  return lines.filter((l) => l.debit || l.credit).map((l) => (mode === "red" ? [l.account, -l.debit || 0, -l.credit || 0] : [l.account, l.credit, l.debit]));
}

/** Редовете балансират ли (сбор дебит = сбор кредит, поне два реда). */
export function balanced(lines: [string, number, number][]) {
  return lines.length >= 2 && lines.reduce((s, l) => s + l[1], 0) === lines.reduce((s, l) => s + l[2], 0);
}

/**
 * Прехвърляне на салдо от една сметка в друга с един коригиращ запис.
 * net = сбор (дебит − кредит) на намерените редове по старата сметка.
 */
export function transferLines(from: string, to: string, net: number): [string, number, number][] {
  if (!net) return [];
  return net > 0 ? [[to, net, 0], [from, 0, net]] : [[from, -net, 0], [to, 0, -net]];
}

export type BalRow = { code: string; name: string; balance: number };
export type BalIssue = { code: string; name: string; balance: number; level: "err" | "warn" | "info"; text: string };

/**
 * Салда от „неправилната“ страна. balance = дебит − кредит към датата.
 * err: не може да има такова салдо (каса на минус); warn: вероятна грешка; info: възможно, но да се провери.
 */
export function balanceIssues(rows: BalRow[]): BalIssue[] {
  const out: BalIssue[] = [];
  const is = (c: string, p: string) => c === p || c.startsWith(p);
  for (const r of rows) {
    const b = r.balance, c = r.code;
    if (!b) continue;
    const add = (level: BalIssue["level"], text: string) => out.push({ code: c, name: r.name, balance: b, level, text });
    if (is(c, "501") && b < 0) add("err", "Касата е на минус: изплатени са повече пари, отколкото е имало. Липсва приходен ордер или разходът е с грешна дата.");
    else if ((is(c, "503") || is(c, "504")) && b < 0) add("warn", "Банковата сметка е на минус. Ако нямате овърдрафт, липсва постъпление или плащане е записано два пъти.");
    else if ((is(c, "30") || is(c, "20") || is(c, "21")) && !is(c, "209") && b < 0) add("warn", "Активът е с кредитно салдо (отрицателна стойност). Обикновено е изписано повече, отколкото е заприходено.");
    else if (is(c, "411") && b < 0) add("info", "Клиентите са с кредитно салдо: получени аванси или надплатени суми. Проверете дали не липсва фактура.");
    else if (is(c, "401") && b > 0) add("info", "Доставчиците са с дебитно салдо: платени аванси или надплатено. Проверете дали не липсва фактура за покупка.");
    else if (is(c, "421") && b > 0) add("warn", "Сметка 421 е с дебитно салдо: изплатено е повече, отколкото е начислено за заплати.");
    else if ((is(c, "4611") || is(c, "4612") || is(c, "4613") || is(c, "4542")) && b > 0) add("info", "Платени са повече осигуровки или данъци, отколкото са начислени (надвнесена сума или плащане преди начисляването).");
    else if (/^(10|11|12)/.test(c) && b > 0 && !is(c, "121") && !is(c, "123")) add("warn", "Сметка от капитала е с дебитно салдо. Проверете началните салда.");
  }
  return out;
}

/** Дни, в които касата е била на минус: от движенията по дати (сортирани) и началното салдо. */
export function negativeDays(open: number, moves: { date: string; amount: number }[]) {
  const days: { date: string; balance: number }[] = [];
  let bal = open;
  const byDay = new Map<string, number>();
  for (const m of moves) byDay.set(m.date, (byDay.get(m.date) ?? 0) + m.amount);
  for (const [date, amt] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    bal += amt;
    if (bal < 0) days.push({ date, balance: bal });
  }
  return days;
}
