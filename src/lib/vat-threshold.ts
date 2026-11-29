// Праг за задължителна регистрация по ДДС (чл. 96 ЗДДС): облагаем оборот над 100 000 лв. за последните 12 последователни месеца.
// 100 000 лв. = 51 129,19 € по фиксирания курс. ЗА ПРОВЕРКА: дали прагът не е променен във връзка с еврото.
// Регистрирането е задължително в 7-дневен срок от края на месеца, в който е надхвърлен прагът (чл. 96, ал. 1).
export const VAT_THRESHOLD = 5112919;

export type ThresholdState = { turnover: number; share: number; level: "ok" | "near" | "over"; exceededMonth: string | null; deadline: string | null };

/** monthly: облагаем оборот по месеци (YYYY-MM -> центове), най-старите първи; today: YYYY-MM-DD. */
export function thresholdState(monthly: Record<string, number>, today: string): ThresholdState {
  const cur = today.slice(0, 7);
  const months: string[] = [];
  let [y, m] = cur.split("-").map(Number);
  for (let i = 0; i < 12; i++) { months.unshift(`${y}-${String(m).padStart(2, "0")}`); m--; if (m === 0) { m = 12; y--; } }
  const turnover = months.reduce((t, k) => t + (monthly[k] ?? 0), 0);
  // първият месец, в който сборът от последните 12 месеца надхвърля прага
  let exceededMonth: string | null = null;
  const keys = Object.keys(monthly).sort();
  for (const k of keys) {
    let [yy, mm] = k.split("-").map(Number), s = 0;
    for (let i = 0; i < 12; i++) { s += monthly[`${yy}-${String(mm).padStart(2, "0")}`] ?? 0; mm--; if (mm === 0) { mm = 12; yy--; } }
    if (s > VAT_THRESHOLD) { exceededMonth = k; break; }
  }
  let deadline: string | null = null;
  if (exceededMonth) {
    const [ey, em] = exceededMonth.split("-").map(Number);
    const end = new Date(Date.UTC(ey, em, 0)).getTime();
    deadline = new Date(end + 7 * 864e5).toISOString().slice(0, 10);
  }
  const share = turnover / VAT_THRESHOLD;
  return { turnover, share, level: turnover > VAT_THRESHOLD ? "over" : share >= 0.8 ? "near" : "ok", exceededMonth, deadline };
}
