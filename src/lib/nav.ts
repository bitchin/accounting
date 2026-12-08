import { deniedModule } from "./modules";
// Навигацията, подредена по бизнес процесите: документи → пари → хора → имущество → месечно → годишно → отчети → настройки.
import {
  AlarmClock, Archive, FileCode2, KeyRound, ArrowLeftRight, BarChart3, BookOpen, Boxes, Bug, Building2, CalendarClock, Camera, Coins, FileSignature, FileText,
  BellRing, History, Home, ListChecks, Inbox, Landmark, Lock, Package, Percent, Receipt, Scale, Settings, ShieldCheck, Sparkles, Upload, UserCog, Users, Wallet,
  ClipboardCheck, Gavel, Plane, Wrench, type LucideIcon,
  FolderOpen,
} from "lucide-react";

/** acc: функция за счетоводителя (скрита в опростения режим); vat: само за регистрирани по ДДС. */
export type NavItem = { href: string; label: string; text: string; icon: LucideIcon; main?: boolean; acc?: boolean; vat?: boolean };
export type NavGroup = { key: string; step?: number; title: string; text: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    key: "home", title: "Начало", text: "Какво трябва да направите днес", items: [
      { href: "/", label: "Начало", text: "Задачи, срокове и парите накратко", icon: Home, main: true },
      { href: "/simple", label: "Моят месец", text: "Качвате документите, а програмата казва какво да подадете и до кога", icon: ListChecks, main: true },
      { href: "/tasks", label: "Задачи и напомняния", text: "Срокове, ваши задачи, известия на телефона и по имейл", icon: BellRing, main: true },
      { href: "/assistant", label: "Асистент", text: "Попитайте за парите, ДДС, заплатите и сроковете с обикновени думи", icon: Sparkles },
    ],
  },
  {
    key: "docs", step: 1, title: "Продажби и покупки", text: "Всичко започва от документа: фактура, бележка, договор", items: [
      { href: "/invoices", label: "Фактури", text: "Издадени и получени фактури, известия, протоколи", icon: FileText, main: true },
      { href: "/sales-docs", label: "Оферти и поръчки", text: "Оферта, поръчка, проформа и стокова разписка", icon: FileText },
      { href: "/invoices/scan", label: "Снимай фактура", text: "Програмата я разчита и попълва вместо вас", icon: Camera },
      { href: "/einvoices", label: "Е-фактури", text: "Изпращане и получаване на фактури като XML (UBL, Peppol, CII)", icon: FileCode2, main: true },
      { href: "/inbox", label: "Документи за счетоводителя", text: "Качване на документи и одобряване от счетоводителя", icon: Inbox },
      { href: "/files", label: "Всички файлове", text: "Всеки качен документ: към какво е, кои не са записани", icon: FolderOpen },
      { href: "/parties", label: "Клиенти и доставчици", text: "Фирми, ЕИК, ДДС номера, проверка във VIES", icon: Building2, main: true },
      { href: "/stock", label: "Склад", text: "Стоки, материали, продукция, наличности и себестойност", icon: Boxes, main: true },
    ],
  },
  {
    key: "money", step: 2, title: "Пари", text: "Плащанията по документите: банка, каса, длъжници", items: [
      { href: "/bank", label: "Банка", text: "Плащания по банка и засичане с фактурите", icon: Landmark, main: true },
      { href: "/bank/import", label: "Качи извлечение", text: "MT940, camt.053 или CSV; плащанията се засичат сами", icon: Upload },
      { href: "/bank/accounts", label: "Банкови сметки", text: "Няколко сметки, валутни сметки, преводи между тях", icon: Landmark },
      { href: "/cash", label: "Каса", text: "Пари в брой, ПКО, РКО и касова книга", icon: Coins, main: true },
      { href: "/vat/fiscal", label: "Касов апарат", text: "Месечен отчет от фискалното устройство: оборот, ДДС, сторно", icon: Receipt },
      { href: "/debtors", label: "Длъжници и лихви", text: "Просрочени фактури, лихва за забава, покани за плащане", icon: AlarmClock },
      { href: "/offset", label: "Прихващане", text: "Насрещни задължения с клиент и доставчик, протокол", icon: ArrowLeftRight, acc: true },
      { href: "/fx", label: "Валути", text: "Курсове, фактури във валута, преоценка", icon: Coins, acc: true },
    ],
  },
  {
    key: "people", step: 3, title: "Хора и заплати", text: "Назначаване, табел, заплати, осигуровки", items: [
      { href: "/employees", label: "Служители", text: "Назначаване, договори, отпуски, болнични, напускане", icon: Users, main: true },
      { href: "/payroll/timesheet", label: "Табел и смени", text: "Отработени часове, извънреден и нощен труд", icon: CalendarClock },
      { href: "/payroll", label: "Заплати", text: "Изчисляване, одобряване и плащане за месеца", icon: Wallet, main: true },
      { href: "/payroll/payslips", label: "Фишове", text: "Фишове за заплатата по имейл или за печат", icon: Receipt },
      { href: "/civil", label: "Граждански договори", text: "Хонорари за конкретна работа", icon: FileSignature },
      { href: "/payroll/trips", label: "Командировки", text: "Заповед, дневни, аванс и отчет", icon: Plane },
      { href: "/payroll/garnishments", label: "Запори", text: "Запорни съобщения и удръжки по чл. 446 ГПК", icon: Gavel, acc: true },
      { href: "/payroll/items", label: "Видове начисления", text: "Свои начисления и удръжки, ваучери за храна, групово въвеждане", icon: Wallet, acc: true },
      { href: "/payroll/rates", label: "Ставки по години", text: "Осигуровки, таван и минимална заплата за всяка година, ТЗПБ", icon: Wallet, acc: true },
      { href: "/payroll/staff", label: "Щатно разписание", text: "Длъжности, бройки, НКПД и заплати", icon: Users, acc: true },
      { href: "/payroll/self", label: "Самоосигуряващи се", text: "Осигуровки на собственика, Декларация 1 с вид 12", icon: UserCog, acc: true },
      { href: "/payroll/reports", label: "Справки за заплати", text: "Ведомост, УП-2, УП-3, служебна бележка, болнични", icon: BarChart3 },
      { href: "/documents", label: "Документи по шаблон", text: "Договори, заповеди, характеристики, печат и PDF", icon: FileSignature },
    ],
  },
  {
    key: "assets", step: 4, title: "Имущество", text: "Машини, техника, коли и тяхната амортизация", items: [
      { href: "/assets", label: "Дълготрайни активи", text: "Въвеждане, амортизация, подобрения, продажба, инвентаризация", icon: Package, main: true },
    ],
  },
  {
    key: "month", step: 5, title: "Месечно приключване", text: "До 14-о ДДС, до 25-о заплатите; после заключвате месеца", items: [
      { href: "/month", label: "Приключване на месеца", text: "Стъпка по стъпка: документи, банка, заплати, ДДС и заключване без да пропуснете нещо", icon: ListChecks, main: true },
      { href: "/vat", label: "ДДС", text: "Дневници, декларация, VIES и плащане до 14-о", icon: Percent, main: true, vat: true },
      { href: "/vat/import", label: "Внос извън ЕС", text: "ДДС по митнически декларации", icon: Percent, acc: true, vat: true },
      { href: "/vat/settings", label: "Особени режими по ДДС", text: "Касова отчетност, частичен кредит, коефициент по чл. 73", icon: Percent, acc: true, vat: true },
      { href: "/payroll/declarations", label: "Декларации 1 и 6", text: "Осигуровки и данъци за заплатите до 25-о", icon: Wallet, main: true },
      { href: "/taxes/payment-order", label: "Платежни към бюджета", text: "Платежно нареждане и файл за банката: ДДС, осигуровки, данъци", icon: Landmark },
      { href: "/saft", label: "SAF-T за НАП", text: "Одиторски файл с цялото счетоводство за месеца", icon: BarChart3, acc: true },
      { href: "/settings#lock", label: "Заключване на периода", text: "След подаване в НАП месецът не може да се променя", icon: Lock, acc: true },
    ],
  },
  {
    key: "year", step: 6, title: "Годишно приключване", text: "Данъци на фирмата, ГФО, ЗКПО, разпределяне на печалбата", items: [
      { href: "/taxes", label: "Данъци на фирмата", text: "Данък върху разходите, авансови вноски, дивиденти", icon: Scale, main: true },
      { href: "/payroll/annual-tax", label: "Годишен данък на служителите", text: "Преизчисляване по чл. 49 ЗДДФЛ и служебни бележки", icon: Wallet, acc: true },
      { href: "/yearend", label: "Годишно приключване", text: "Пълен ГФО със сравнителни данни, баланс, ОПР, ЗКПО", icon: BarChart3, main: true },
      { href: "/yearend/zkpo", label: "Годишна декларация по ЗКПО", text: "Декларация по чл. 92: данъчна печалба, данък, авансови вноски", icon: Scale, acc: true },
    ],
  },
  {
    key: "reports", step: 7, title: "Отчети и счетоводство", text: "Справки за собственика и регистри за счетоводителя", items: [
      { href: "/reports", label: "Отчети и справки", text: "Приходи и разходи, паричен поток, капитал, обекти, бюджет, НСИ, чл. 73", icon: BarChart3, main: true },
      { href: "/ledger", label: "Счетоводство", text: "Оборотна ведомост, хронологичен регистър, сметкоплан с обяснения", icon: BookOpen, main: true, acc: true },
      { href: "/ledger/tools", label: "Инструменти за счетоводителя", text: "Сторно, сверки с контрагенти и банка, проверки, масови корекции", icon: Wrench, main: true },
      { href: "/ledger/checks", label: "Проверки на счетоводството", text: "Неравни записи, каса на минус, ДДС срещу дневниците, документи без записи", icon: ClipboardCheck, acc: true },
      { href: "/ledger/recon", label: "Сверки", text: "Клиенти и доставчици срещу 411/401, банка и каса срещу извлечението", icon: Scale, acc: true },
      { href: "/ledger/bulk", label: "Масови корекции", text: "Прехвърляне, смяна на сметка и сторно на много записи наведнъж", icon: Wrench, acc: true },
      { href: "/ledger/new", label: "Ръчно контиране", text: "Запис без документ, шаблони", icon: BookOpen, acc: true },
      { href: "/ledger/recurring", label: "Повтарящи се записи", text: "Наем, абонаменти и други всеки месец", icon: BookOpen, acc: true },
      { href: "/ledger/accounts", label: "Подсметки", text: "Аналитични сметки, напр. 6021 Наем офис или 411/1", icon: BookOpen, acc: true },
    ],
  },
  {
    key: "setup", title: "Настройки и администрация", text: "Фирми, потребители, архив, сигурност", items: [
      { href: "/settings", label: "Данни за фирмата", text: "Име, ЕИК, ДДС, адрес, управител, IBAN, кодове за НАП", icon: Settings, main: true },
      { href: "/companies", label: "Фирми", text: "Смяна на фирмата или добавяне на нова", icon: Building2, main: true },
      { href: "/firm", label: "Счетоводна кантора", text: "Срокове на всички фирми, напомняния, общ календар", icon: Building2, acc: true },
      { href: "/ledger/opening", label: "Начални салда", text: "Салдата при започване или преминаване от друга програма", icon: Scale, acc: true },
      { href: "/import", label: "Прехвърляне от друга програма", text: "Контрагенти, фактури и стоки от Microinvest, Ажур и др.", icon: Upload },
      { href: "/settings/api", label: "API за външни системи", text: "Ключове, с които онлайн магазин или друга програма създава фактури тук", icon: KeyRound },
      { href: "/users", label: "Потребители", text: "Кой има достъп и с каква роля, смяна на парола", icon: UserCog },
      { href: "/backup", label: "Архив и възстановяване", text: "Копие на данните, автоматичен архив всеки ден", icon: Archive },
      { href: "/privacy", label: "Сигурност и лични данни", text: "Криптиране, GDPR, данни на напуснали", icon: ShieldCheck },
      { href: "/audit", label: "Дневник на действията", text: "Кой какво е въвел, променил или изтрил", icon: History, acc: true },
      { href: "/errors", label: "Грешки", text: "Дневник на грешките в програмата", icon: Bug, acc: true },
    ],
  },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);

/** deny: забранени за потребителя раздели (ключове от modules.ts) – не се показват в менюто. */
export type NavMode = { acc: boolean; vat: boolean; deny?: string[] };
/** Менюто според режима: собственикът вижда само това, което му трябва. Пълното меню е в режим за счетоводител. */
const allowed = (i: NavItem, mode: NavMode) => !mode.deny?.length || !deniedModule(i.href.split("#")[0], mode.deny);
export const navAllowed = allowed;
export function navFor(mode: NavMode): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => (mode.acc || !i.acc) && (mode.vat || !i.vat) && allowed(i, mode)) })).filter((g) => g.items.length);
}
export function hiddenCount(mode: NavMode) {
  return ALL_NAV.length - navFor(mode).reduce((n, g) => n + g.items.length, 0);
}

/** Най-точното съвпадение на текущия адрес с пункт от менюто. */
export function activeHref(path: string) {
  let best = "";
  for (const { href } of ALL_NAV) {
    const h = href.split("#")[0];
    if ((h === "/" ? path === "/" : path === h || path.startsWith(h + "/")) && h.length > best.length) best = h;
  }
  return best;
}

/** Цвят на всяка група: икони, активен пункт, номер на стъпката, плочки. Класовете са изписани изцяло заради Tailwind. */
export const TONE: Record<string, { icon: string; active: string; badge: string; tile: string; bar: string; soft: string }> = {
  home: { icon: "text-emerald-600", active: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-100", badge: "bg-emerald-500 text-white", tile: "bg-emerald-50 text-emerald-700", bar: "from-emerald-400 to-teal-400", soft: "bg-emerald-50/60" },
  docs: { icon: "text-sky-600", active: "bg-sky-50 text-sky-800 ring-1 ring-sky-100", badge: "bg-sky-500 text-white", tile: "bg-sky-50 text-sky-700", bar: "from-sky-400 to-cyan-400", soft: "bg-sky-50/60" },
  money: { icon: "text-emerald-600", active: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-100", badge: "bg-emerald-500 text-white", tile: "bg-emerald-50 text-emerald-700", bar: "from-emerald-400 to-lime-400", soft: "bg-emerald-50/60" },
  people: { icon: "text-violet-600", active: "bg-violet-50 text-violet-800 ring-1 ring-violet-100", badge: "bg-violet-500 text-white", tile: "bg-violet-50 text-violet-700", bar: "from-violet-400 to-fuchsia-400", soft: "bg-violet-50/60" },
  assets: { icon: "text-amber-600", active: "bg-amber-50 text-amber-800 ring-1 ring-amber-100", badge: "bg-amber-500 text-white", tile: "bg-amber-50 text-amber-700", bar: "from-amber-400 to-orange-400", soft: "bg-amber-50/60" },
  month: { icon: "text-rose-600", active: "bg-rose-50 text-rose-800 ring-1 ring-rose-100", badge: "bg-rose-500 text-white", tile: "bg-rose-50 text-rose-700", bar: "from-rose-400 to-pink-400", soft: "bg-rose-50/60" },
  year: { icon: "text-orange-600", active: "bg-orange-50 text-orange-800 ring-1 ring-orange-100", badge: "bg-orange-500 text-white", tile: "bg-orange-50 text-orange-700", bar: "from-orange-400 to-amber-400", soft: "bg-orange-50/60" },
  reports: { icon: "text-indigo-600", active: "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-100", badge: "bg-indigo-500 text-white", tile: "bg-indigo-50 text-indigo-700", bar: "from-indigo-400 to-blue-400", soft: "bg-indigo-50/60" },
  setup: { icon: "text-slate-500", active: "bg-slate-100 text-slate-900 ring-1 ring-slate-200", badge: "bg-slate-500 text-white", tile: "bg-slate-100 text-slate-700", bar: "from-slate-400 to-slate-300", soft: "bg-slate-50" },
};

/** Групата, към която принадлежи адресът (за цвета на заглавието на страницата). */
export function groupOf(path: string) {
  const h = activeHref(path);
  return NAV.find((g) => g.items.some((i) => i.href.split("#")[0] === h));
}
