export const statusUi = {
  active: { label: "На работа", tone: "green" as const },
  starting: { label: "Започва скоро", tone: "violet" as const },
  sick: { label: "Болничен", tone: "red" as const },
  leave: { label: "В отпуск", tone: "amber" as const },
};
const COLORS = ["bg-rose-100 text-rose-700", "bg-sky-100 text-sky-700", "bg-amber-100 text-amber-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-orange-100 text-orange-700"];
export const avatar = (id: number) => COLORS[id % COLORS.length];
export const initials = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("");
