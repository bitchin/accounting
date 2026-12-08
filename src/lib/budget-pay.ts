import { money } from "./format";
// Платежни нареждания към бюджета (НАП): ДДС, осигуровки и данъци по заплатите, корпоративен данък, авансови вноски, данък върху разходите, дивиденти
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { ensureTaxes, advanceSchedule, taxesData } from "./taxes";

type Q = PGlite | Transaction;

/*
 * ВАЖНО: IBAN-ите и кодовете за вид плащане по-долу са ориентировъчни (по публикуваните от НАП стойности за единната сметка от 2020 г.).
 * Преди първото плащане ги сверете с актуалния списък на nra.bg („Сметки и кодове за плащане“) и при нужда ги променете
 * от страницата „Платежни към бюджета“: промените се пазят за фирмата и важат за следващите нареждания.
 */
export const NAP_BIC = "BNBGBGSD";
export const NAP_NAME = "НАП (Централно управление)";
export const NAP_DEFAULTS: Record<BudgetType, { label: string; iban: string; code: string; account: string }> = {
  vat: { label: "ДДС за внасяне", iban: "BG88BNBG96618000195001", code: "442400", account: "4539" },
  ddfl: { label: "Данък върху доходите (ДДФЛ) по трудови и граждански договори", iban: "BG88BNBG96618000195001", code: "110000", account: "4542" },
  doo: { label: "ДОО: пенсии, общо заболяване и майчинство, безработица, ТЗПБ", iban: "BG88BNBG96618000195001", code: "551111", account: "4611" },
  zo: { label: "Здравно осигуряване", iban: "BG88BNBG96618000195001", code: "581111", account: "4612" },
  dzpo: { label: "ДЗПО: универсален пенсионен фонд", iban: "BG88BNBG96618000195001", code: "561111", account: "4613" },
  corp: { label: "Корпоративен данък (годишен)", iban: "BG88BNBG96618000195001", code: "112111", account: "4541" },
  advance: { label: "Авансова вноска по ЗКПО", iban: "BG88BNBG96618000195001", code: "112111", account: "4541" },
  exptax: { label: "Данък върху разходите (ЗКПО)", iban: "BG88BNBG96618000195001", code: "112211", account: "4543" },
  divtax: { label: "Данък при източника върху дивиденти", iban: "BG88BNBG96618000195001", code: "112911", account: "4545" },
};
export type BudgetType = "vat" | "ddfl" | "doo" | "zo" | "dzpo" | "corp" | "advance" | "exptax" | "divtax";
export const BUDGET_TYPES = Object.keys(NAP_DEFAULTS) as BudgetType[];

/** Вид на документа, по който се плаща (поле в платежното): 1 декларация, 4 авансова вноска, 9 други. */
export const DOC_KINDS = { "1": "Декларация", "4": "Авансова вноска", "9": "Други" } as const;

const ready = new WeakSet<object>();
export async function ensureBudget(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec("create table if not exists budget_codes (kind text primary key, iban text not null, code text not null)");
  await ensureTaxes(pg);
  ready.add(pg);
}

export async function budgetCodes(pg: Q) {
  await ensureBudget(pg);
  const own = new Map((await pg.query<{ kind: string; iban: string; code: string }>("select kind, iban, code from budget_codes")).rows.map((r) => [r.kind, r]));
  return Object.fromEntries(BUDGET_TYPES.map((k) => [k, { ...NAP_DEFAULTS[k], ...(own.get(k) ? { iban: own.get(k)!.iban, code: own.get(k)!.code, custom: true } : { custom: false }) }])) as Record<BudgetType, (typeof NAP_DEFAULTS)[BudgetType] & { custom: boolean }>;
}

export type Order = {
  type: BudgetType; label: string; amount: number; reason: string; iban: string; code: string;
  docKind: keyof typeof DOC_KINDS; docNo: string; docDate: string; periodFrom: string; periodTo: string; due: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const mm = (y: number, m: number) => `${pad(m)}.${y}`;

async function credits(pg: Q, accounts: string[], from: string, to: string, docTypes?: string[]) {
  const rows = (await pg.query<{ account: string; s: number }>(
    `select l.account, coalesce(sum(l.credit-l.debit),0)::int s from journal j join journal_lines l on l.entry_id=j.id
     where l.account = any($1::text[]) and j.date between $2 and $3 ${docTypes ? "and j.doc_type = any($4::text[])" : ""} group by 1`,
    docTypes ? [accounts, from, to, docTypes] : [accounts, from, to])).rows;
  return new Map(rows.map((r) => [r.account, Number(r.s)]));
}

/** Нарежданията за избрания повод: vat (месец), payroll (месец), corp / exptax (година), advance (година + номер), divtax (месец). */
export async function buildOrders(pg: Q, what: string, y: number, m: number, n = 0): Promise<{ title: string; orders: Order[]; note?: string }> {
  const c = await budgetCodes(pg);
  const mk = (type: BudgetType, amount: number, reason: string, o: Partial<Order>): Order => ({
    type, label: c[type].label, amount, reason, iban: c[type].iban, code: c[type].code, docKind: "1", docNo: "", docDate: "", periodFrom: "", periodTo: "", due: "", ...o,
  });
  if (what === "vat") {
    const { vatMonthQ } = await import("./vat");
    const closed = (await pg.query<{ s: number }>("select coalesce(sum(l.credit-l.debit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where j.doc_type='vat_close' and j.doc_id=$1 and l.account='4539'", [y * 100 + m])).rows[0].s;
    let due = Number(closed);
    let note: string | undefined;
    if (!(await pg.query("select 1 from vat_periods where year=$1 and month=$2", [y, m])).rows.length) {
      const vm = await vatMonthQ(pg, y, m, "9999-12-31");
      due = vm.decl["01-20"] - vm.decl["01-40"];
      note = "Месецът още не е приключен по ДДС. Сумата е по текущите данни и може да се промени.";
    }
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    return { title: `ДДС за ${mm(y, m)}`, note: due <= 0 ? "За този месец няма ДДС за внасяне (данъкът е за приспадане или възстановяване)." : note,
      orders: due > 0 ? [mk("vat", due, `ДДС за ${mm(y, m)}`, { periodFrom: `${y}-${pad(m)}-01`, periodTo: lastDay(y, m), due: `${ny}-${pad(nm)}-14` })] : [] };
  }
  if (what === "payroll") {
    const from = `${y}-${pad(m)}-01`, to = lastDay(y, m);
    const s = await credits(pg, ["4542", "4611", "4612", "4613"], from, to, ["payroll", "civil"]);
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    const o = { periodFrom: from, periodTo: to, due: `${ny}-${pad(nm)}-25` };
    const list: [BudgetType, string][] = [["doo", "4611"], ["zo", "4612"], ["dzpo", "4613"], ["ddfl", "4542"]];
    return { title: `Осигуровки и данъци за заплатите за ${mm(y, m)}`, note: list.every(([, a]) => !s.get(a)) ? "Няма начислени заплати или граждански договори за месеца. Първо одобрете заплатите." : undefined,
      orders: list.filter(([, a]) => (s.get(a) ?? 0) > 0).map(([t, a]) => mk(t, s.get(a)!, `${NAP_DEFAULTS[t].label.split(":")[0]} за ${mm(y, m)}`, o)) };
  }
  if (what === "corp") {
    const tax = Number((await pg.query<{ s: number }>("select coalesce(sum(l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='4541' and j.doc_type='yearclose' and j.doc_id=$1", [y])).rows[0].s);
    const adv = Number((await pg.query<{ s: number }>("select coalesce(sum(amount),0)::int s from payments where counter_account='4541' and direction='out' and date between $1 and $2", [`${y}-04-01`, `${y}-12-31`])).rows[0].s);
    const due = tax - adv;
    return { title: `Корпоративен данък за ${y}`, note: !tax ? `Годината ${y} още не е приключена или няма данък.` : due <= 0 ? "Авансовите вноски покриват данъка. Няма какво да се доплаща." : adv ? `Данък ${money(tax)} минус авансови вноски ${money(adv)}.` : undefined,
      orders: due > 0 ? [mk("corp", due, `Корпоративен данък за ${y}`, { periodFrom: `${y}-01-01`, periodTo: `${y}-12-31`, due: `${y + 1}-03-31` })] : [] };
  }
  if (what === "exptax") {
    const s = await credits(pg, ["4543"], `${y}-01-01`, `${y}-12-31`, ["exptax"]);
    const due = s.get("4543") ?? 0;
    return { title: `Данък върху разходите за ${y}`, note: due ? undefined : "Няма начислен данък върху разходите за годината.",
      orders: due > 0 ? [mk("exptax", due, `Данък върху разходите за ${y}`, { periodFrom: `${y}-01-01`, periodTo: `${y}-12-31`, due: `${y + 1}-03-31` })] : [] };
  }
  if (what === "advance") {
    const t = await taxesData(pg, y);
    if (t.mode === "none") return { title: `Авансови вноски за ${y}`, note: "Фирмата не прави авансови вноски за тази година (приходите за миналата са под прага).", orders: [] };
    const sch = advanceSchedule(y, t.mode, t.expected);
    const i = Math.max(0, Math.min(sch.length - 1, n));
    const [name, due, amount] = sch[i];
    return { title: `Авансова вноска по ЗКПО: ${name} ${y}`, note: amount ? undefined : "Очакваният данък е нула. Въведете го в [Данъци на фирмата](/taxes).",
      orders: amount > 0 ? [mk("advance", amount, `Авансова вноска ЗКПО ${name} ${y}`, { docKind: "4", periodFrom: `${y}-01-01`, periodTo: `${y}-12-31`, due })] : [] };
  }
  if (what === "divtax") {
    const from = `${y}-${pad(m)}-01`, to = lastDay(y, m);
    const s = await credits(pg, ["4545"], from, to, ["dividend"]);
    const due = s.get("4545") ?? 0;
    const qEnd = Math.ceil(m / 3) * 3; // до края на месеца след тримесечието
    const dy = qEnd === 12 ? y + 1 : y, dm = qEnd === 12 ? 1 : qEnd + 1;
    return { title: `Данък върху дивиденти, разпределени през ${mm(y, m)}`, note: due ? undefined : "Няма удържан данък върху дивиденти за месеца.",
      orders: due > 0 ? [mk("divtax", due, `Данък при източника върху дивиденти ${mm(y, m)}`, { periodFrom: from, periodTo: to, due: lastDay(dy, dm) })] : [] };
  }
  return { title: "Платежно нареждане", orders: [] };
}

/** Основание за файла към банката (латиница, до 140 знака): вид плащане, вид/номер/дата на документа, период, ЕИК. */
export function remittance(o: Order, eik: string) {
  const d = (s: string) => (s ? s.split("-").reverse().join(".") : "");
  return [`VP ${o.code}`, `D ${o.docKind}${o.docNo ? " " + o.docNo : ""}${o.docDate ? " " + d(o.docDate) : ""}`, o.periodFrom ? `P ${d(o.periodFrom)}-${d(o.periodTo)}` : "", eik ? `EIK ${eik}` : "", o.reason]
    .filter(Boolean).join(" / ");
}
