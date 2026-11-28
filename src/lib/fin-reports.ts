import "server-only";
// Финансови справки: паричен поток (пряк метод), собствен капитал, бюджет, НСИ, справка по чл. 73 ЗДДФЛ
import { db } from "./db";
import { ensureCostCenters } from "./costcenters";
import { ensureTaxes } from "./taxes";
import { calcCivil } from "./civil";

const isMoney = (a: string) => a.startsWith("50");

// ---------- Отчет за паричните потоци ----------
export const CF_GROUPS = {
  operating: { label: "Парични потоци от основна дейност", items: {
    customers: "Постъпления от клиенти", suppliers: "Плащания на доставчици", staff: "Плащания на персонала и по граждански договори",
    taxes: "Платени данъци и осигуровки (без корпоративен данък)", profitTax: "Платен корпоративен данък", interest: "Платени и получени лихви", other: "Други потоци от основна дейност",
  } },
  investing: { label: "Парични потоци от инвестиционна дейност", items: { assets: "Покупка и продажба на дълготрайни активи", other: "Други инвестиционни потоци" } },
  financing: { label: "Парични потоци от финансова дейност", items: { capital: "Вноски на собственика / капитал", loans: "Получени и върнати заеми", dividends: "Изплатени дивиденти", other: "Други финансови потоци" } },
} as const;
type Group = keyof typeof CF_GROUPS;

function classify(acc: string): [Group, string] {
  if (/^2[0-2]/.test(acc)) return ["investing", "assets"];
  if (/^10|^11|^12/.test(acc)) return ["financing", "capital"];
  if (/^15/.test(acc)) return ["financing", "loans"];
  if (acc === "493" || acc === "4545") return ["financing", "dividends"];
  if (acc === "491") return ["financing", "other"];
  if (/^41|^70|^72(?!1)/.test(acc)) return ["operating", "customers"];
  if (/^40|^30|^60[1-3]|^609|^61/.test(acc)) return ["operating", "suppliers"];
  if (acc === "421" || acc === "422" || acc === "425") return ["operating", "staff"];
  if (acc === "4541") return ["operating", "profitTax"];
  if (/^45|^46|^606/.test(acc)) return ["operating", "taxes"];
  if (acc === "621" || acc === "721") return ["operating", "interest"];
  return ["operating", "other"];
}

export async function cashFlow(from: string, to: string) {
  const pg = await db();
  const { rows } = await pg.query<{ entry_id: number; account: string; d: number }>(`
    select l.entry_id, l.account, (l.debit - l.credit)::int d from journal_lines l join journal j on j.id=l.entry_id
    where j.date between $1 and $2 and j.doc_type<>'yearclose' and l.entry_id in (select entry_id from journal_lines where account like '50%')`, [from, to]);
  const byEntry = new Map<number, { account: string; d: number }[]>();
  for (const r of rows) byEntry.set(r.entry_id, [...(byEntry.get(r.entry_id) ?? []), r]);
  const sums: Record<string, number> = {};
  for (const lines of byEntry.values()) {
    const m = lines.filter((l) => isMoney(l.account)).reduce((s, l) => s + l.d, 0); // + постъпление
    if (!m) continue; // преводи между банка и каса
    const other = lines.filter((l) => !isMoney(l.account));
    const w = other.reduce((s, l) => s + Math.abs(l.d), 0);
    if (!w) continue;
    let left = m;
    other.forEach((l, i) => {
      const part = i === other.length - 1 ? left : Math.round((m * Math.abs(l.d)) / w);
      left -= part;
      const [g, k] = classify(l.account);
      sums[`${g}.${k}`] = (sums[`${g}.${k}`] ?? 0) + part;
    });
  }
  const opening = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account like '50%' and j.date < $1", [from])).rows[0].s);
  const closing = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account like '50%' and j.date <= $1", [to])).rows[0].s);
  const groups = (Object.keys(CF_GROUPS) as Group[]).map((g) => {
    const items = Object.entries(CF_GROUPS[g].items).map(([k, label]) => ({ key: k, label, amount: sums[`${g}.${k}`] ?? 0 }));
    return { key: g, label: CF_GROUPS[g].label, items, total: items.reduce((s, i) => s + i.amount, 0) };
  });
  const net = groups.reduce((s, g) => s + g.total, 0);
  return { groups, net, opening, closing, diff: closing - opening - net };
}

// ---------- Отчет за собствения капитал ----------
export const EQ_COLS = [
  { key: "capital", label: "Основен капитал", match: (a: string) => a === "101" || a === "102" },
  { key: "reserves", label: "Резерви", match: (a: string) => a.startsWith("11") },
  { key: "retained", label: "Натрупани печалби и загуби", match: (a: string) => a === "121" || a === "122" },
  { key: "current", label: "Текущ резултат", match: (a: string) => a === "123" },
] as const;

export async function equityStatement(y: number) {
  const pg = await db();
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const { rows } = await pg.query<{ account: string; doc_type: string; c: number; before: boolean }>(`
    select l.account, j.doc_type, sum(l.credit - l.debit)::int c, j.date < $1 before
    from journal_lines l join journal j on j.id=l.entry_id
    where j.date <= $2 and (l.account like '10%' or l.account like '11%' or l.account like '12%') group by 1,2,4`, [from, to]);
  const col = (a: string) => EQ_COLS.find((c) => c.match(a))?.key;
  const row = () => Object.fromEntries(EQ_COLS.map((c) => [c.key, 0])) as Record<(typeof EQ_COLS)[number]["key"], number>;
  const opening = row(), result = row(), allocation = row(), dividends = row(), capital = row(), other = row();
  for (const r of rows) {
    const k = col(r.account);
    if (!k) continue;
    const target = r.before || r.doc_type === "opening" ? opening : r.doc_type === "yearclose" ? result : r.doc_type === "allocate" ? allocation : r.doc_type === "dividend" ? dividends : (k === "capital" ? capital : other);
    target[k] += r.c;
  }
  // неприключена година: резултатът от сметки 6 и 7 още не е в 123
  const closed = (await pg.query("select 1 from journal where doc_type='yearclose' and doc_id=$1", [y])).rows.length > 0;
  if (!closed) {
    const pl = Number((await pg.query<{ s: number }>("select coalesce(sum(l.credit-l.debit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where j.date between $1 and $2 and (l.account like '6%' or l.account like '7%')", [from, to])).rows[0].s);
    result.current += pl;
  }
  const closing = row();
  for (const c of EQ_COLS) closing[c.key] = opening[c.key] + result[c.key] + allocation[c.key] + dividends[c.key] + capital[c.key] + other[c.key];
  return {
    closed,
    rows: [
      { label: `Салдо към 1 януари ${y}`, v: opening, strong: true },
      { label: closed ? "Печалба / загуба за годината" : "Печалба / загуба за годината (преди приключване, без данък)", v: result },
      { label: "Разпределение на печалбата от минали години", v: allocation },
      { label: "Дивиденти", v: dividends },
      { label: "Увеличение / намаление на капитала", v: capital },
      { label: "Други изменения", v: other },
      { label: `Салдо към 31 декември ${y}`, v: closing, strong: true },
    ],
  };
}

// ---------- Бюджет ----------
export async function budgetReport(y: number, now: { year: number; month: number }) {
  const pg = await db();
  await ensureCostCenters(pg);
  const accs = (await pg.query<{ code: string; name: string }>("select code, name from accounts where (code like '6%' or code like '7%') order by code")).rows;
  const plan = (await pg.query<{ account: string; month: number; amount: number }>("select account, month, amount from budgets where year=$1", [y])).rows;
  const fact = (await pg.query<{ account: string; m: number; s: number }>(`
    select l.account, extract(month from j.date)::int m, sum(case when l.account like '7%' then l.credit-l.debit else l.debit-l.credit end)::int s
    from journal j join journal_lines l on l.entry_id=j.id where j.date between $1 and $2 and j.doc_type<>'yearclose' and (l.account like '6%' or l.account like '7%') group by 1,2`, [`${y}-01-01`, `${y}-12-31`])).rows;
  const elapsed = y < now.year ? 12 : y > now.year ? 0 : now.month; // текущият месец се брои като изминал
  const lines = accs.map((a) => {
    const p = Array.from({ length: 12 }, (_, i) => plan.find((x) => x.account === a.code && x.month === i + 1)?.amount ?? 0);
    const f = Array.from({ length: 12 }, (_, i) => fact.find((x) => x.account === a.code && x.m === i + 1)?.s ?? 0);
    const planYtd = p.slice(0, elapsed).reduce((s, v) => s + v, 0), factYtd = f.slice(0, elapsed).reduce((s, v) => s + v, 0);
    const planYear = p.reduce((s, v) => s + v, 0);
    // прогноза: фактическото досега + планът за оставащите месеци, коригиран с изпълнението досега
    const ratio = planYtd ? factYtd / planYtd : 1;
    const forecast = factYtd + Math.round(p.slice(elapsed).reduce((s, v) => s + v, 0) * (planYtd ? ratio : 1));
    return { code: a.code, name: a.name, income: a.code.startsWith("7"), plan: p, fact: f, planYtd, factYtd, planYear, forecast, used: planYear !== 0 || f.some((v) => v !== 0) };
  });
  return { lines, elapsed };
}

// ---------- НСИ: годишен отчет за предприятията ----------
export async function nsiData(y: number) {
  const pg = await db();
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const acc = async (like: string, sign: 1 | -1) => Number((await pg.query<{ s: number }>(`select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where j.date between $1 and $2 and j.doc_type<>'yearclose' and l.account like $3`, [from, to, like])).rows[0].s) * sign;
  const revenue = [
    { label: "Приходи от продажба на продукция (702)", v: await acc("702%", -1) },
    { label: "Приходи от услуги (703)", v: await acc("703%", -1) },
    { label: "Приходи от продажба на стоки (704)", v: await acc("704%", -1) },
    { label: "Приходи от наеми (706)", v: await acc("706%", -1) },
    { label: "Други приходи (709)", v: await acc("709%", -1) },
    { label: "Финансови приходи (72)", v: await acc("72%", -1) },
  ];
  const expenses = [
    { label: "Разходи за материали (601)", v: await acc("601%", 1) },
    { label: "Разходи за външни услуги (602)", v: await acc("602%", 1) },
    { label: "Разходи за амортизации (603)", v: await acc("603%", 1) },
    { label: "Разходи за заплати (604)", v: await acc("604%", 1) },
    { label: "Разходи за осигуровки (605)", v: await acc("605%", 1) },
    { label: "Данъци, такси и други (606)", v: await acc("606%", 1) },
    { label: "Други разходи (609)", v: await acc("609%", 1) },
    { label: "Финансови разходи (62)", v: await acc("62%", 1) },
  ];
  // средносписъчен брой: средно от броя заети във всеки месец
  const emps = (await pg.query<{ start_date: string; end_date: string | null }>("select start_date::text, end_date::text from employees")).rows;
  let sum = 0;
  for (let m = 1; m <= 12; m++) {
    const first = `${y}-${String(m).padStart(2, "0")}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    sum += emps.filter((e) => e.start_date <= last && (!e.end_date || e.end_date >= first)).length;
  }
  const avgEmployees = Math.round((sum / 12) * 10) / 10;
  const endEmployees = emps.filter((e) => e.start_date <= to && (!e.end_date || e.end_date > to)).length;
  const salaries = await acc("604%", 1), social = await acc("605%", 1);
  const civil = Number((await pg.query<{ s: number }>("select coalesce(sum(amount),0)::int s from civil_contracts where date between $1 and $2", [from, to])).rows[0].s);
  const assetsAcquired = Number((await pg.query<{ s: number }>("select coalesce(sum(cost),0)::int s from assets where acquired_on between $1 and $2", [from, to])).rows[0].s);
  const assetsDisposed = Number((await pg.query<{ s: number }>("select coalesce(sum(cost),0)::int s from assets where disposed_on between $1 and $2", [from, to])).rows[0].s);
  const stockEnd = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account like '30%' and j.date <= $1", [to])).rows[0].s);
  return { revenue, expenses, avgEmployees, endEmployees, salaries, social, civil, assetsAcquired, assetsDisposed, stockEnd,
    totalRevenue: revenue.reduce((s, r) => s + r.v, 0), totalExpenses: expenses.reduce((s, r) => s + r.v, 0) };
}

// ---------- Справка по чл. 73, ал. 1 ЗДДФЛ ----------
// Видовете доход са по раздели на ЗДДФЛ. Кодовете в официалния файл на НАП трябва да се проверят по актуалните указания преди подаване.
export const ART73_KINDS = {
  civil: { label: "Извънтрудови правоотношения (чл. 35)", code: "35" },
  rent: { label: "Наем или друго възмездно ползване (чл. 31)", code: "31" },
  dividend: { label: "Дивиденти и ликвидационни дялове (чл. 38)", code: "38" },
  other: { label: "Други доходи (чл. 35)", code: "35" },
} as const;
export type Art73Kind = keyof typeof ART73_KINDS;
export type Art73Row = { egn: string; name: string; kind: Art73Kind; gross: number; costs: number; insurance: number; tax: number; source: string; id?: number };

export async function art73(y: number): Promise<Art73Row[]> {
  const pg = await db();
  await ensureCostCenters(pg);
  await ensureTaxes(pg);
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const out: Art73Row[] = [];
  for (const c of (await pg.query<{ name: string; egn: string; amount: number; insured: boolean }>("select name, egn, amount, insured from civil_contracts where coalesce(paid_on, date) between $1 and $2", [from, to])).rows) {
    const k = calcCivil(c.amount, c.insured);
    out.push({ egn: c.egn, name: c.name, kind: "civil", gross: c.amount, costs: c.amount - k.taxable, insurance: k.empTotal, tax: k.tax, source: "Граждански договор" });
  }
  for (const d of (await pg.query<{ name: string; egn: string | null; gross: number; tax: number; kind: string }>("select name, egn, gross, tax, kind from dividends where date between $1 and $2 and kind in ('person','foreign')", [from, to])).rows)
    out.push({ egn: d.egn ?? "", name: d.name, kind: "dividend", gross: d.gross, costs: 0, insurance: 0, tax: d.tax, source: "Дивидент" });
  for (const m of (await pg.query<{ id: number; egn: string; name: string; kind: Art73Kind; gross: number; costs: number; tax: number }>("select id, egn, name, kind, gross, costs, tax from art73_manual where year=$1 order by id", [y])).rows)
    out.push({ ...m, insurance: 0, source: "Ръчно въведено" });
  // обединяване по лице и вид доход
  const map = new Map<string, Art73Row>();
  for (const r of out) {
    if (r.id) { map.set(`m${r.id}`, r); continue; }
    const key = `${r.egn}|${r.kind}`, prev = map.get(key);
    if (prev) { prev.gross += r.gross; prev.costs += r.costs; prev.insurance += r.insurance; prev.tax += r.tax; }
    else map.set(key, { ...r });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "bg"));
}

/** Текстов файл (разделител ;) за справката. Форматът е ориентировъчен: проверете актуалната спецификация на НАП. */
export function art73Txt(eik: string, y: number, rows: Art73Row[]) {
  const e = (c: number) => (c / 100).toFixed(2);
  return [`${eik};${y};${rows.length}`, ...rows.map((r, i) => [i + 1, r.egn, r.name, ART73_KINDS[r.kind].code, e(r.gross), e(r.costs), e(r.insurance), e(r.tax)].join(";"))].join("\r\n") + "\r\n";
}
