import type { ItemType } from "@/lib/stock-core";
export const typeTone: Record<ItemType, "sky" | "violet" | "green"> = { goods: "sky", material: "violet", product: "green" };
export const q = (n: number) => n.toLocaleString("bg-BG", { maximumFractionDigits: 3 });
export const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";
export const td = "whitespace-nowrap px-3 py-2";
export const tdn = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
