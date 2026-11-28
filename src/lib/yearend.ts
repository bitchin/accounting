import "server-only";
import { db } from "./db";
import { disposalTaxAdjustments } from "./assets";

type Bal = Map<string, number>; // дебит - кредит

/** Видове данъчни преобразувания по ЗКПО за ръчно въвеждане (увеличения и намаления на счетоводния резултат). */
export const ZKPO_ARTICLES: { key: string; side: "inc" | "dec"; label: string }[] = [
  { key: "26-2", side: "inc", label: "Разходи, които не са документално обосновани (чл. 26, т. 2)" },
  { key: "26-6", side: "inc", label: "Глоби и други административни наказания (чл. 26, т. 6)" },
  { key: "26-7", side: "inc", label: "Неустойки и обезщетения, които не са с характер на разходи по дейността (чл. 26, т. 7)" },
  { key: "26-11", side: "inc", label: "Разходи, несвързани с дейността (чл. 26, т. 11)" },
  { key: "34-inc", side: "inc", label: "Обезценка на вземания (чл. 34)" },
  { key: "38-inc", side: "inc", label: "Провизии и начисления за неизползвани отпуски (чл. 38)" },
  { key: "31", side: "inc", label: "Дарения над признатия размер (чл. 31)" },
  { key: "other-inc", side: "inc", label: "Друго увеличение" },
  { key: "34-dec", side: "dec", label: "Възстановена или отписана обезценка на вземания (чл. 34)" },
  { key: "38-dec", side: "dec", label: "Използвани или отписани провизии (чл. 38)" },
  { key: "27", side: "dec", label: "Необлагаеми приходи от дивиденти (чл. 27)" },
  { key: "other-dec", side: "dec", label: "Друго намаление" },
];
export const ZKPO_DDL = "create table if not exists zkpo_adjust (id serial primary key, year int not null, article text not null, label text not null, amount int not null, note text, created_at timestamptz default now())";
const sumStart = (b: Bal, ...prefixes: string[]) => [...b.entries()].filter(([a]) => prefixes.some((p) => a.startsWith(p))).reduce((t, [, v]) => t + v, 0);

/** Салда по сметки: баланс към 31.12 и обороти по приходи/разходи за годината (без приключвателните записи). */
async function balances(y: number) {
  const pg = await db();
  const end = `${y}-12-31`, start = `${y}-01-01`;
  const q = async (where: string, params: unknown[]) => new Map((await pg.query<{ account: string; s: number }>(
    `select l.account, sum(l.debit-l.credit)::int s from journal j join journal_lines l on l.entry_id=j.id where ${where} group by l.account`, params)).rows.map((r) => [r.account, r.s]));
  const bs = await q("j.date <= $1 and j.doc_type <> 'yearclose'", [end]);
  const pl = await q("j.date between $1 and $2 and j.doc_type <> 'yearclose'", [start, end]);
  return { bs, pl };
}

export async function yearEnd(y: number) {
  const pg = await db();
  const { bs, pl } = await balances(y);
  const P = (...p: string[]) => sumStart(pl, ...p);
  // ---- Отчет за приходите и разходите (по характер на разходите) ----
  const income = { sales: -P("70"), finance: -P("72"), other: -P("709") };
  income.sales -= income.other; // 709 е в "други приходи"
  const expenses = { materials: P("601"), services: P("602"), depr: P("603"), salaries: P("604"), social: P("605"), other: P("606", "609", "611"), finance: P("62") };
  const totalIncome = income.sales + income.finance + income.other;
  const totalExp = Object.values(expenses).reduce((a, b) => a + b, 0);
  const profit = totalIncome - totalExp;

  // ---- ЗКПО: данъчни преобразувания ----
  const dep = (await pg.query<{ a: number; x: number }>("select coalesce(sum(amount),0)::int a, coalesce(sum(tax_amount),0)::int x from depr_lines where year=$1", [y])).rows[0];
  const expTax = (await pg.query<{ s: number }>("select coalesce(sum(l.credit-l.debit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='4543' and j.doc_type='exptax' and j.date between $1 and $2", [`${y}-01-01`, `${y}-12-31`])).rows[0].s;
  type Adj = { label: string; amount: number; manualId?: number };
  const increases: Adj[] = [{ label: "Счетоводна амортизация (чл. 54 ЗКПО)", amount: Number(dep.a) }, ...(expTax ? [{ label: "Данък върху разходите (чл. 26, т. 1 ЗКПО)", amount: Number(expTax) }] : [])];
  const decreases: Adj[] = [{ label: "Данъчна амортизация (чл. 55 ЗКПО)", amount: Number(dep.x) }];
  // отписани активи: обратно счетоводната балансова стойност, приспада се данъчната (чл. 66 ЗКПО)
  const disp = await disposalTaxAdjustments(pg, y);
  if (disp.accBook) increases.push({ label: "Счетоводна стойност на отписани активи (чл. 66 ЗКПО)", amount: disp.accBook });
  if (disp.taxBook) decreases.push({ label: "Данъчна стойност на отписани активи (чл. 66 ЗКПО)", amount: disp.taxBook });
  // неизплатени доходи на физически лица към 31.12 (заплати и хонорари, сметки 421 и 422): признават се в годината на изплащане (чл. 43)
  const unpaid = (b: Bal) => Math.max(0, -sumStart(b, "421", "422"));
  const unpaidNow = unpaid(bs);
  if (unpaidNow) increases.push({ label: "Неизплатени до 31.12 доходи на физически лица (чл. 43 ЗКПО)", amount: unpaidNow });
  const prev = await pg.query<{ account: string; s: number }>(
    "select l.account, sum(l.debit-l.credit)::int s from journal j join journal_lines l on l.entry_id=j.id where j.date <= $1 and j.doc_type <> 'yearclose' and (l.account like '421%' or l.account like '422%') group by l.account", [`${y - 1}-12-31`]);
  const unpaidPrev = unpaid(new Map(prev.rows.map((r) => [r.account, r.s])));
  if (unpaidPrev) decreases.push({ label: `Изплатени през годината доходи на физически лица, неизплатени към 31.12.${y - 1} (чл. 43 ЗКПО)`, amount: unpaidPrev });
  // ръчно въведени преобразувания
  await pg.exec(ZKPO_DDL);
  const manual = (await pg.query<{ id: number; article: string; label: string; amount: number; note: string | null }>("select id, article, label, amount, note from zkpo_adjust where year=$1 order by id", [y])).rows;
  for (const a of manual) {
    const side = ZKPO_ARTICLES.find((x) => x.key === a.article)?.side ?? "inc";
    (side === "inc" ? increases : decreases).push({ label: a.label + (a.note ? ` – ${a.note}` : ""), amount: a.amount, manualId: a.id });
  }
  const taxProfit = profit + increases.reduce((t, i) => t + i.amount, 0) - decreases.reduce((t, i) => t + i.amount, 0);
  const tax = taxProfit > 0 ? Math.round(taxProfit * 0.1) : 0;
  const net = profit - tax;

  // ---- Баланс (съкратен, за микро- и малки предприятия) ----
  const B = (...p: string[]) => sumStart(bs, ...p);
  const pos = (v: number) => Math.max(0, v), neg = (v: number) => Math.max(0, -v);
  const fixed = B("20", "21") + B("24"); // 24 е с кредитно салдо
  const stock = B("30");
  const receivables = B("411") + B("412") + pos(B("4531") + B("4532") + B("4538") + B("4539")) + pos(B("498")) + pos(B("422")) ;
  const cash = B("50");
  const assets = fixed + stock + receivables + cash;
  const capital = -B("101", "102");
  const reserves = -B("11");
  const retained = -B("121", "122");
  const payables = -B("401", "402") + neg(B("421")) + neg(B("422")) + neg(B("4531") + B("4532") + B("4538") + B("4539")) + -B("4542", "4543", "4544") + -B("46") + neg(B("498")) + -B("15");
  const taxPayable = -B("4541") + tax;
  const equity = capital + reserves + retained + net;
  const liabilities = payables + taxPayable;
  const pg2 = await pg.query("select 1 from journal where doc_type='yearclose' and extract(year from date)=$1", [y]);
  return {
    y, income, expenses, totalIncome, totalExp, profit, increases, decreases, taxProfit, tax, net,
    balance: { fixed, stock, receivables, cash, assets, capital, reserves, retained, current: net, equity, payables, taxPayable, liabilities, total: equity + liabilities },
    closed: pg2.rows.length > 0,
  };
}

/** Проверки преди приключване. */
export async function yearChecks(y: number, now: { year: number; month: number }) {
  const pg = await db();
  const last = y < now.year ? 12 : now.month - 1;
  const months = Array.from({ length: Math.max(0, last) }, (_, i) => i + 1);
  const vat = (await pg.query<{ month: number }>("select month from vat_periods where year=$1", [y])).rows.map((r) => r.month);
  const pay = (await pg.query<{ month: number }>("select month from payroll_runs where year=$1 and approved_at is not null", [y])).rows.map((r) => r.month);
  const dep = (await pg.query<{ month: number }>("select month from depr_runs where year=$1", [y])).rows.map((r) => r.month);
  const firstInv = (await pg.query<{ m: number | null }>("select min(extract(month from date))::int m from journal where extract(year from date)=$1 and doc_type<>'opening'", [y])).rows[0].m ?? 1;
  const hasEmp = (await pg.query("select 1 from employees limit 1")).rows.length > 0;
  const hasAssets = (await pg.query("select 1 from assets limit 1")).rows.length > 0;
  const rel = months.filter((m) => m >= firstInv);
  return [
    { label: "ДДС е приключен за всички месеци", ok: rel.every((m) => vat.includes(m)), missing: rel.filter((m) => !vat.includes(m)), href: "/vat" },
    ...(hasEmp ? [{ label: "Заплатите са одобрени за всички месеци", ok: rel.every((m) => pay.includes(m)), missing: rel.filter((m) => !pay.includes(m)), href: "/payroll" }] : []),
    ...(hasAssets ? [{ label: "Амортизацията е начислена за всички месеци", ok: rel.every((m) => dep.includes(m) || m < 2), missing: rel.filter((m) => !dep.includes(m) && m >= 2), href: "/assets" }] : []),
    { label: "Годината е приключила (31 декември е минал)", ok: y < now.year, missing: [], href: "" },
  ];
}
