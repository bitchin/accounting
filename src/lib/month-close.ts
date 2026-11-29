import "server-only";
import { db, lockedUntil } from "./db";
import { payrollMonth, getCompany } from "./queries";
import { vatMonth } from "./vat";
import { runChecks } from "./acc-tools";
import { ensureInbox } from "./inbox";
import { NOW } from "./queries";

const pad = (n: number) => String(n).padStart(2, "0");
export const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

export type StepStatus = "done" | "todo" | "warn" | "na";
export type MonthStep = {
  key: string; title: string; question: string; what: string; after: string;
  status: StepStatus; critical: boolean; facts: string[]; problems: string[];
  links: { href: string; label: string; primary?: boolean }[];
  confirmable: boolean; confirmed: boolean; blocked?: boolean; // blocked = потвърждението не е възможно, докато има проблеми
};

const DDL = "create table if not exists month_confirm (period text not null, step text not null, at timestamptz default now(), primary key (period, step))";
export async function confirmStep(period: string, step: string, on: boolean) {
  const pg = await db();
  await pg.exec(DDL);
  if (on) await pg.query("insert into month_confirm (period, step) values ($1,$2) on conflict do nothing", [period, step]);
  else await pg.query("delete from month_confirm where period=$1 and step=$2", [period, step]);
}

const eur = (c: number) => new Intl.NumberFormat("bg-BG", { style: "currency", currency: "EUR" }).format(c / 100);

/** Стъпките за приключване на месеца със състояние, изчислено от данните. */
export async function monthSteps(y: number, m: number) {
  const pg = await db();
  await pg.exec(DDL);
  await ensureInbox(pg);
  const period = `${y}-${pad(m)}`, from = `${period}-01`, to = lastDay(y, m);
  const [co, pay, vat, checks, lu] = await Promise.all([getCompany(), payrollMonth(y, m), vatMonth(y, m, NOW.date), runChecks(from, to), lockedUntil(pg)]);
  const one = async (sql: string, p: unknown[]) => Number((await pg.query<{ n: number }>(sql, p)).rows[0]?.n ?? 0);
  const [pending, inCnt, outCnt, bankMoves, cashBal, stockItems, assetsN, deprN] = await Promise.all([
    one("select count(*)::int n from inbox_docs where status='pending'", []),
    one("select count(*)::int n from invoices where kind='in' and date between $1 and $2 and annulled_at is null", [from, to]),
    one("select count(*)::int n from invoices where kind='out' and date between $1 and $2 and annulled_at is null", [from, to]),
    one("select count(*)::int n from journal_lines l join journal j on j.id=l.entry_id where j.date between $1 and $2 and l.account like '50%' and l.account<>'501'", [from, to]),
    one("select coalesce(sum(l.debit-l.credit),0)::int n from journal_lines l join journal j on j.id=l.entry_id where j.date <= $1 and l.account='501'", [to]),
    one("select count(*)::int n from stock_items", []).catch(() => 0),
    one("select count(*)::int n from assets where acquired_on <= $2 and (disposed_on is null or disposed_on >= $1)", [from, to]),
    one("select count(*)::int n from depr_lines where year=$1 and month=$2", [y, m]),
  ]);
  // плащания без фактура и без посочена сметка отиват в 498 „за уточняване“ – това са несъпоставените движения
  const unm = (await pg.query<{ n: number; s: number }>("select count(*)::int n, coalesce(sum(amount),0)::int s from payments where date between $1 and $2 and invoice_id is null and (counter_account is null or counter_account='498')", [from, to])).rows[0];
  const unmatched = Number(unm.n), unmatchedSum = Number(unm.s);
  const confirmed = new Set((await pg.query<{ step: string }>("select step from month_confirm where period=$1", [period])).rows.map((r) => r.step));
  const S: MonthStep[] = [];
  const ymQ = `?p=${period}`;

  S.push({
    key: "docs", title: "Документи", critical: true, confirmable: true, confirmed: confirmed.has("docs"), blocked: pending > 0,
    question: "Въведохте ли всички фактури – издадени и получени – за месеца?",
    what: "Програмата смята ДДС и разходите само от въведените документи. Фактура, която липсва, не влиза в ДДС декларацията и в резултата.",
    after: "Закъснял документ след подаване на ДДС означава коригираща (поправителна) декларация, а понякога и лихва.",
    facts: [`${outCnt} издадени и ${inCnt} получени фактури за месеца`], problems: pending > 0 ? [`${pending} документа чакат преглед в „Входящи документи“. Прегледайте ги.`] : [],
    links: [{ href: "/inbox", label: "Входящи документи", primary: pending > 0 }, { href: "/invoices/new", label: "Нова фактура" }, { href: "/simple", label: "Качи документи" }],
    status: confirmed.has("docs") && pending === 0 ? "done" : pending > 0 ? "warn" : "todo",
  });
  S.push({
    key: "bank", title: "Банка", critical: true, confirmable: true, confirmed: confirmed.has("bank"), blocked: unmatched > 0,
    question: "Качихте ли банковото извлечение за месеца и сходи ли салдото с банката?",
    what: "От извлечението програмата отчита плащанията по фактурите и таксите. Така длъжниците и доставчиците показват верни суми.",
    after: "Без извлечение фактурите остават „неплатени“ и ще получите напомняния за вече платени суми.",
    facts: [bankMoves ? `${bankMoves} банкови движения за месеца` : "Няма банкови движения за месеца", ...(unmatched === 0 && bankMoves > 0 ? ["Всички плащания са свързани с фактура или сметка"] : [])],
    problems: [...(bankMoves === 0 ? ["Няма нито едно движение по банкова сметка. Ако фирмата има банкова сметка, качете извлечението."] : []),
      ...(unmatched > 0 ? [`${unmatched} плащания (общо ${eur(unmatchedSum)}) не са свързани с фактура. Покажете към коя фактура или сметка са.`] : [])],
    links: [{ href: unmatched > 0 ? `/bank?unmatched=1&p=${period}` : "/bank/import", label: unmatched > 0 ? "Свържи плащанията" : "Качи извлечение", primary: bankMoves === 0 || unmatched > 0 }, ...(unmatched > 0 ? [{ href: "/bank/import", label: "Качи извлечение" }] : []), { href: "/bank", label: "Банка" }],
    status: unmatched > 0 || bankMoves === 0 ? "warn" : confirmed.has("bank") ? "done" : "todo",
  });
  S.push({
    key: "cash", title: "Каса", critical: false, confirmable: true, confirmed: confirmed.has("cash"),
    question: "Съвпада ли касата в програмата с парите в касата?",
    what: "Броите наличните пари и ги сравнявате със салдото. Касата не може да е отрицателна – ако е, липсва приходен документ.",
    after: "Разлика в касата е нарушение при проверка и се отчита като липса или излишък.",
    facts: [`Салдо на касата към ${to.split("-").reverse().join(".")}: ${eur(cashBal)}`], problems: cashBal < 0 ? ["Касата е отрицателна – вероятно липсва приход или е сгрешена дата."] : [],
    links: [{ href: "/cash", label: "Каса", primary: cashBal < 0 }],
    status: cashBal < 0 ? "warn" : confirmed.has("cash") ? "done" : "todo",
  });
  if (stockItems > 0) S.push({
    key: "stock", title: "Склад", critical: false, confirmable: true, confirmed: confirmed.has("stock"),
    question: "Всички доставки и продажби на стока записани ли са в склада?",
    what: "Складът дава себестойността на продадените стоки и наличностите в баланса.",
    after: "Грешна наличност изкривява печалбата и баланса в края на годината.",
    facts: [`${stockItems} артикула в склада`], problems: [],
    links: [{ href: "/stock", label: "Склад", primary: true }],
    status: confirmed.has("stock") ? "done" : "todo",
  });
  const staff = pay.lines.length;
  S.push({
    key: "payroll", title: "Заплати", critical: staff > 0, confirmable: false, confirmed: false,
    question: staff ? "Отбелязахте ли отпуските и болничните и одобрихте ли заплатите?" : "Нямате служители – няма какво да правите тук.",
    what: "Одобрението изчислява осигуровките и данъка и записва заплатите в счетоводството. След одобрение месецът не се променя лесно.",
    after: "Одобрените заплати стават основа за Декларации 1 и 6 и за банковия файл с преводите.",
    facts: staff ? [`${staff} служители`, pay.approved ? "Заплатите са одобрени" : "Заплатите още не са одобрени", ...(pay.paidOn ? ["Заплатите са платени"] : [])] : [],
    problems: staff && !pay.approved ? ["Заплатите не са одобрени."] : [],
    links: staff ? [{ href: `/payroll?p=${period}`, label: "Заплати", primary: !pay.approved }, { href: `/simple#people`, label: "Отсъствия" }] : [],
    status: !staff ? "na" : pay.approved ? "done" : "todo",
  });
  if (assetsN > 0) S.push({
    key: "depr", title: "Амортизации", critical: false, confirmable: false, confirmed: false,
    question: "Начислена ли е амортизацията на активите за месеца?",
    what: "Всеки месец активите губят част от стойността си и това е разход, който намалява печалбата и данъка.",
    after: "Пропусната амортизация означава по-висока печалба и данък, а ЗКПО не позволява да се навакса задна дата.",
    facts: [`${assetsN} активи`, deprN ? "Амортизацията е начислена" : "Амортизацията още не е начислена"], problems: deprN ? [] : ["Няма начислена амортизация за месеца."],
    links: [{ href: "/assets", label: "Дълготрайни активи", primary: !deprN }],
    status: deprN ? "done" : "warn",
  });
  const vatOn = co.vat_registered;
  const vatAmt = vat.payable - vat.refundable;
  S.push({
    key: "vat", title: "ДДС", critical: vatOn, confirmable: false, confirmed: false,
    question: vatOn ? "Прегледахте ли дневниците и приключихте ли ДДС за месеца?" : "Фирмата не е регистрирана по ДДС.",
    what: "Програмата събира ДДС по продажби и покупки в дневниците и декларацията. „Приключи месеца“ заключва ДДС периода.",
    after: `Декларацията и дневниците се подават в НАП до 14-о на следващия месец.${vatOn ? ` Към момента: ${vatAmt >= 0 ? "за плащане " + eur(vatAmt) : "за възстановяване " + eur(-vatAmt)}.` : ""}`,
    facts: vatOn ? [vat.closed ? "ДДС периодът е приключен" : "ДДС периодът не е приключен", `Срок за подаване: ${vat.dueDate.split("-").reverse().join(".")}`] : [],
    problems: vatOn && !vat.closed ? ["ДДС за месеца не е приключен."] : [],
    links: vatOn ? [{ href: `/vat?p=${period}`, label: "ДДС за месеца", primary: !vat.closed }, { href: `/vat/files?y=${y}&m=${m}`, label: "Файлове за НАП" }] : [],
    status: !vatOn ? "na" : vat.closed ? "done" : "todo",
  });
  const errs = checks.filter((c) => c.level === "err"), warns = checks.filter((c) => c.level === "warn");
  S.push({
    key: "checks", title: "Проверка на счетоводството", critical: true, confirmable: false, confirmed: false,
    question: "Има ли в записите за месеца грешки или съмнителни неща?",
    what: "Програмата сама проверява дали записите балансират, има ли документи без контрагент, отрицателна каса, неразпределени суми и др.",
    after: "Грешките трябва да се поправят преди заключване – после това става по-трудно и оставя следа в дневника на действията.",
    facts: [`${checks.length - errs.length - warns.length} проверки са наред`], problems: [...errs.map((c) => `Грешка: ${c.title}`), ...warns.map((c) => `Внимание: ${c.title}`)],
    links: [{ href: `/ledger/checks?from=${from}&to=${to}`, label: "Виж проверките", primary: errs.length > 0 }, { href: "/ledger/recon", label: "Сверки" }],
    status: errs.length ? "todo" : warns.length ? "warn" : "done",
  });
  const decl = pay.lines.length > 0;
  S.push({
    key: "pay", title: "Данъци и осигуровки за плащане", critical: false, confirmable: false, confirmed: false,
    question: "Платени ли са данъците и осигуровките, които падежират?",
    what: "ДДС се плаща до 14-о, осигуровките и данъкът върху заплатите – до 25-о на следващия месец.",
    after: "Закъснялото плащане е лихва и глоба. Платежните се правят от програмата.",
    facts: decl ? [pay.paidOn ? "Заплатите са платени" : "Заплатите още не са платени"] : [], problems: [],
    links: [{ href: `/taxes/payment-order?what=payroll&y=${y}&m=${m}`, label: "Платежни" }, { href: `/payroll/declarations?p=${period}`, label: "Декларации 1 и 6" }],
    status: decl && !pay.paidOn ? "todo" : "done",
  });

  const criticalOpen = S.filter((s) => s.critical && s.status !== "done" && s.status !== "na");
  const locked = !!lu && lu >= to;
  return { period, from, to, steps: S, criticalOpen, locked, lockedUntil: lu, ready: criticalOpen.length === 0 };
}
