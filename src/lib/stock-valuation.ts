/** Стойност на излишък в центове; при липса на средна цена се иска ръчна оценка. */
export function inventorySurplusValue(qty: number, average: number, manualCost?: number): number | null {
  const cost = average > 0 ? average : manualCost ?? 0;
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost <= 0) return null;
  const amount = Math.round(qty * cost);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}
