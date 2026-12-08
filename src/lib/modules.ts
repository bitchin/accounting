// Права по раздели: собственикът решава кой от останалите потребители в коя част на програмата да влиза.
// Роля „собственик“ (и главният собственик) винаги има достъп до всичко. Липсата на запис = достъп до всички раздели.
export type ModuleKey = "sales" | "stock" | "money" | "payroll" | "assets" | "tax" | "ledger";
export const MODULES: { key: ModuleKey; label: string; hint: string; prefixes: string[] }[] = [
  { key: "sales", label: "Продажби и покупки", hint: "фактури, оферти, клиенти и доставчици", prefixes: ["/invoices", "/sales-docs", "/einvoices", "/inbox", "/files", "/parties"] },
  { key: "stock", label: "Склад", hint: "артикули, наличности, движения", prefixes: ["/stock"] },
  { key: "money", label: "Пари", hint: "банка, каса, длъжници, валути", prefixes: ["/bank", "/cash", "/debtors", "/offset", "/fx"] },
  { key: "payroll", label: "Хора и заплати", hint: "служители, заплати, договори, запори", prefixes: ["/employees", "/payroll", "/civil", "/documents"] },
  { key: "assets", label: "Имущество", hint: "дълготрайни активи", prefixes: ["/assets"] },
  { key: "tax", label: "ДДС и данъци", hint: "дневници, декларации, SAF-T", prefixes: ["/vat", "/taxes", "/saft"] },
  { key: "ledger", label: "Счетоводство и отчети", hint: "дневник, оборотна ведомост, годишно приключване", prefixes: ["/ledger", "/reports", "/yearend", "/import"] },
];

const under = (path: string, p: string) => path === p || path.startsWith(p + "/");
/** Към кой раздел принадлежи адресът (null за общите страници: начало, настройки, потребители). */
export function moduleOf(pathname: string): ModuleKey | null {
  return MODULES.find((m) => m.prefixes.some((p) => under(pathname, p)))?.key ?? null;
}
/** Забранен ли е разделът на адреса за потребител със списък на забранените раздели. */
export function deniedModule(pathname: string, denied: string[] | undefined): ModuleKey | null {
  const m = moduleOf(pathname);
  return m && denied?.includes(m) ? m : null;
}
export const moduleLabel = (k: string) => MODULES.find((m) => m.key === k)?.label ?? k;
