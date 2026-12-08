// Места в програмата, към които водят съобщенията: „Отидете в …“ трябва да е линк, а не само текст.
// Съобщенията са обикновени низове (минават и през ?err=), затова линкът се пише в текста:
//   [видим текст](/адрес?параметри)  – изричен линк, може с предварително избрани дата, валута и т.н.
//   „Име от менюто“ или „раздел Име“ – става линк сам, ако името е в менюто или в PLACE_ALIASES.
// Показва ги компонентът LinkedText (Notice го ползва за всички съобщения след действие).
import { ALL_NAV } from "./nav";

/** Имена, с които съобщенията наричат страници, освен етикетите от менюто. */
export const PLACE_ALIASES: Record<string, string> = {
  "Валутни курсове": "/fx",
  "Курсове": "/fx",
  "Настройки": "/settings",
  "Данни за фирмата": "/settings",
  "Кодове за НАП и НОИ": "/settings#nap",
  "Кодове за декларациите към НАП": "/settings#nap",
  "Бланка за документите": "/settings/letterhead",
  "Заключен период": "/settings#lock",
  "Получени е-фактури": "/einvoices",
  "Входящи документи": "/inbox",
  "Документи за месеца": "/simple",
  "Незаписани документи": "/files",
  "Длъжници": "/debtors",
  "Повтарящи се записи": "/ledger/recurring",
  "Попълнени": "/documents",
  "Преоценка": "/fx/revalue",
  "Още": "/more",
  "Отчети": "/reports",
  "Годишно приключване": "/yearend",
  "Данъци": "/taxes",
  "Заплатите": "/payroll",
  "Банката": "/bank",
  "Касата": "/cash",
  "Склада": "/stock",
};

/** Име → адрес, най-дългите първи (за да не се хване „Банка“ вместо „Банкови сметки“). */
export const PLACES: [string, string][] = (() => {
  const m = new Map<string, string>();
  for (const i of ALL_NAV) if (!m.has(i.label)) m.set(i.label, i.href);
  for (const [k, v] of Object.entries(PLACE_ALIASES)) m.set(k, v);
  return [...m.entries()].sort((a, b) => b[0].length - a[0].length);
})();

export const placeHref = (name: string) => PLACES.find(([n]) => n === name)?.[1] ?? null;

/** Изричен линк в текста на съобщение. Адресът трябва да е вътрешен (започва с „/“). */
export const mdLink = (text: string, href: string) => `[${text.replace(/[[\]]/g, "")}](${href.replace(/[()\s]/g, encodeURIComponent)})`;

/** Страницата с курсовете, отворена на валутата и датата (там се изтегля или въвежда курсът). */
export const fxRateHref = (ccy: string, date?: string, back?: string) => {
  const q = new URLSearchParams({ ccy });
  if (date) q.set("date", date);
  if (back) q.set("back", back);
  return `/fx?${q.toString()}#kurs`;
};

/** Само вътрешни адреси: съобщенията може да съдържат текст от файлове и от потребители. */
export const safeHref = (h: string) => /^\/(?!\/)/.test(h) && !/^\/\\/.test(h) ? h : null;

/** Текстът без изричните линкове (където съобщението вече е вътре в линк). */
export const plainText = (s: string) => s.replace(/\[([^\]\n]+)\]\((\/[^)\s]*)\)/g, "$1");

/** ДДС за месеца на дадена дата (там се отваря приключен месец). */
export const vatMonthHref = (date: string) => `/vat?p=${date.slice(0, 7)}`;
/** Изречението „първо отворете месеца в раздел ДДС“ с линк точно към месеца. */
export const openVatMonth = (date: string) => /^\d{4}-\d{2}/.test(date) ? `първо ${mdLink("отворете месеца в раздел ДДС", vatMonthHref(date))}` : "първо отворете месеца в раздел ДДС";
