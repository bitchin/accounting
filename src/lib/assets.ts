// Дълготрайни активи: категории по ЗКПО (чл. 55) и изчисляване на амортизацията.
// Счетоводна амортизация: линейна, по полезния живот. Данъчна: по годишната норма от ЗКПО.
// И двете започват от месеца след въвеждането в употреба. Нормите трябва да се проверят от счетоводител.
// Последващи разходи (подобрения) увеличават стойността от месеца след тях: остатъкът се разпределя
// за оставащия полезен живот, а данъчната норма се прилага върху увеличената данъчна стойност.
import type { PGlite } from "@electric-sql/pglite";

export type AssetCatDef = { key: string; label: string; account: string; tax: "I" | "II" | "III" | "IV" | "V" | "VI" | "VII" | "—"; taxRate: number; years: number; intangible?: boolean; hint?: string };

export const ASSET_CATS: readonly AssetCatDef[] = [
  { key: "computers", label: "Компютри, телефони и периферия", account: "204", tax: "IV", taxRate: 0.5, years: 3 },
  { key: "machines", label: "Машини и производствено оборудване", account: "204", tax: "II", taxRate: 0.3, years: 8 },
  { key: "cars", label: "Леки автомобили", account: "206", tax: "V", taxRate: 0.25, years: 5 },
  { key: "transport", label: "Бусове, камиони и друг транспорт", account: "206", tax: "III", taxRate: 0.1, years: 8 },
  { key: "furniture", label: "Обзавеждане и инвентар", account: "207", tax: "VII", taxRate: 0.15, years: 7 },
  { key: "buildings", label: "Сгради", account: "203", tax: "I", taxRate: 0.04, years: 25 },
  { key: "facilities", label: "Съоръжения (огради, пътища, мрежи)", account: "205", tax: "I", taxRate: 0.04, years: 20 },
  { key: "software", label: "Софтуер и право на ползване на софтуер", account: "213", tax: "IV", taxRate: 0.5, years: 3, intangible: true },
  { key: "licenses", label: "Лицензи, патенти, марки, концесии (с ограничен срок)", account: "212", tax: "VI", taxRate: 0, years: 5, intangible: true, hint: "Данъчната норма е 100% разделено на срока на правото, но не повече от 33⅓% годишно." },
  { key: "development", label: "Продукти от развойна дейност", account: "211", tax: "VII", taxRate: 0.15, years: 5, intangible: true },
  { key: "goodwill", label: "Търговска репутация", account: "214", tax: "—", taxRate: 0, years: 10, intangible: true, hint: "Търговската репутация не се амортизира за данъчни цели." },
];
export type AssetCat = AssetCatDef;
export const assetCat = (key: string): AssetCat => ASSET_CATS.find((c) => c.key === key) ?? ASSET_CATS[0];

export type Improvement = { id?: number; date: string; amount: number };
export type AssetIn = { id: number; category: string; acquired_on: string; cost: number; years: number; disposed_on: string | null; improvements?: Improvement[] };

/** Годишна данъчна норма за конкретния актив (кат. VI зависи от срока). */
export function taxRateOf(a: { category: string; years: number }) {
  const c = assetCat(a.category);
  if (c.tax === "VI") return Math.min(1 / Math.max(1, a.years), 1 / 3);
  return c.taxRate;
}
export const taxRateLabel = (a: { category: string; years: number }) => `${(Math.round(taxRateOf(a) * 10000) / 100).toLocaleString("bg-BG")}%`;

/** Месецът като число: година*12 + (месец-1). */
export const mi = (y: number, m: number) => y * 12 + m - 1;
export const fromMi = (i: number) => [Math.floor(i / 12), (i % 12) + 1] as const;
export const dateMi = (d: string) => mi(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
/** Първият месец с амортизация: месецът след придобиването. */
export const startMi = (a: AssetIn) => dateMi(a.acquired_on) + 1;
/** Последният месец с амортизация: месецът преди отписването. */
const endMi = (a: AssetIn) => (a.disposed_on ? dateMi(a.disposed_on) - 1 : Infinity);
/** Подобренията действат от месеца след датата им. */
const imps = (a: AssetIn) => (a.improvements ?? []).map((i) => ({ eff: dateMi(i.date) + 1, amount: i.amount })).sort((x, y) => x.eff - y.eff);

/** Стойност с подобренията, влезли в сила до месец idx включително (по подразбиране всички). */
export const totalCost = (a: AssetIn, idx = Infinity) => a.cost + imps(a).filter((i) => i.eff <= idx).reduce((s, i) => s + i.amount, 0);
/** Стойност с всички записани подобрения (както е в баланса). */
export const bookCost = (a: AssetIn) => a.cost + (a.improvements ?? []).reduce((s, i) => s + i.amount, 0);

/** Колко месеца амортизация се полагат до месец idx включително. */
export const monthsUpTo = (a: AssetIn, idx: number) => Math.max(0, Math.min(idx, endMi(a)) - startMi(a) + 1);

/** Натрупана счетоводна амортизация, която трябва да има до месец idx. */
export function accTarget(a: AssetIn, idx: number) {
  const last = Math.min(idx, endMi(a));
  let seg = startMi(a), remaining = a.years * 12, book = a.cost, acc = 0;
  for (const i of imps(a)) {
    if (i.eff > last) break;
    if (i.eff > seg) {
      const n = Math.min(i.eff - seg, remaining);
      const d = remaining > 0 ? Math.round((book * n) / remaining) : 0;
      acc += d; book -= d; remaining -= n; seg = i.eff;
    }
    book += i.amount;
    // подобрение след края на полезния живот: амортизира се за нов пълен срок
    if (remaining <= 0) remaining = a.years * 12;
  }
  const n = Math.max(0, Math.min(last - seg + 1, remaining));
  if (n > 0 && remaining > 0) acc += Math.round((book * n) / remaining);
  return Math.min(totalCost(a, last), acc);
}

/** Натрупана данъчна амортизация до месец idx. */
export function taxTarget(a: AssetIn, idx: number) {
  const rate = taxRateOf(a);
  if (!rate) return 0;
  const last = Math.min(idx, endMi(a));
  let seg = startMi(a), value = a.cost, acc = 0;
  for (const i of imps(a)) {
    if (i.eff > last) break;
    if (i.eff > seg) { acc += (value * rate * (i.eff - seg)) / 12; seg = i.eff; }
    value += i.amount;
  }
  if (last >= seg) acc += (value * rate * (last - seg + 1)) / 12;
  return Math.min(totalCost(a, last), Math.round(acc));
}

/** Счетоводна амортизация за следващия месец (приблизително, за показване). */
export function monthly(a: AssetIn, idx?: number) {
  const k = idx ?? Math.max(startMi(a), dateMi(new Date().toISOString().slice(0, 10)));
  return accTarget(a, k) - accTarget(a, k - 1);
}

/** План по години: счетоводна и данъчна амортизация и балансова стойност в края на годината. */
export function schedule(a: AssetIn) {
  const out: { year: number; acc: number; tax: number; book: number; taxBook: number; cost: number; accTotal: number; taxTotal: number }[] = [];
  const s = startMi(a);
  let y = fromMi(s)[0];
  const lastImp = Math.max(s, ...imps(a).map((i) => i.eff));
  for (let guard = 0; guard < 80; guard++, y++) {
    const endOfYear = mi(y, 12), endPrev = mi(y - 1, 12);
    const acc = accTarget(a, endOfYear) - accTarget(a, endPrev);
    const tax = taxTarget(a, endOfYear) - taxTarget(a, endPrev);
    if (!acc && !tax && y > fromMi(s)[0] && endPrev >= lastImp) break;
    const cost = totalCost(a, endOfYear);
    out.push({ year: y, acc, tax, cost, accTotal: accTarget(a, endOfYear), taxTotal: taxTarget(a, endOfYear), book: cost - accTarget(a, endOfYear), taxBook: cost - taxTarget(a, endOfYear) });
  }
  return out;
}

// ---------- Таблици на разширенията (създават се при нужда) ----------
type Q = Pick<PGlite, "query">;
export const ASSETS_DDL = `
alter table assets add column if not exists location text;
alter table assets add column if not exists responsible text;
alter table assets add column if not exists sale_invoice_id int;
alter table assets add column if not exists dispose_reason text;
create table if not exists asset_improvements (id serial primary key, asset_id int not null references assets(id) on delete cascade, date date not null,
  amount int not null, description text not null, invoice_id int, source_account text not null default '498');
create table if not exists asset_counts (id serial primary key, date date not null, commission text not null default '', note text not null default '', posted_at timestamptz);
create table if not exists asset_count_lines (count_id int not null references asset_counts(id) on delete cascade, asset_id int not null references assets(id) on delete cascade,
  status text not null default 'found' check (status in ('found','missing','damaged','scrap')), note text not null default '', primary key (count_id, asset_id));
`;
const ready = new WeakSet<object>();
export async function ensureAssets(pg: Q) {
  if (ready.has(pg)) return;
  for (const stmt of ASSETS_DDL.split(";").map((x) => x.trim()).filter(Boolean)) await pg.query(stmt);
  ready.add(pg);
}

/** Подобренията по активи: map asset_id -> списък. */
export async function improvementsMap(pg: Q) {
  await ensureAssets(pg);
  const { rows } = await pg.query<{ id: number; asset_id: number; date: string; amount: number }>("select id, asset_id, date::text, amount from asset_improvements order by date, id");
  const m = new Map<number, Improvement[]>();
  for (const r of rows) { if (!m.has(r.asset_id)) m.set(r.asset_id, []); m.get(r.asset_id)!.push({ id: r.id, date: r.date, amount: r.amount }); }
  return m;
}

/**
 * ЗКПО при отписване (чл. 66): финансовият резултат се увеличава със счетоводната балансова стойност
 * и се намалява с данъчната стойност на отписаните през годината активи.
 */
export async function disposalTaxAdjustments(pg: Q, y: number) {
  await ensureAssets(pg);
  const { rows } = await pg.query<{ id: number; cost: number; a: number; x: number }>(`
    select a.id, (a.cost + coalesce((select sum(amount) from asset_improvements i where i.asset_id=a.id),0))::int cost,
      coalesce((select sum(amount) from depr_lines d where d.asset_id=a.id),0)::int a,
      coalesce((select sum(tax_amount) from depr_lines d where d.asset_id=a.id),0)::int x
    from assets a where a.disposed_on between $1 and $2`, [`${y}-01-01`, `${y}-12-31`]);
  return { accBook: rows.reduce((s, r) => s + r.cost - r.a, 0), taxBook: rows.reduce((s, r) => s + r.cost - r.x, 0) };
}
