// Запори върху заплатите (чл. 446 ГПК) и командировки (Наредба за командировките в страната и в чужбина).
import type { PGlite, Transaction } from "@electric-sql/pglite";

type Q = PGlite | Transaction;

export const MORE_DDL = `
create table if not exists garnishments (id serial primary key, employee_id int not null references employees(id) on delete cascade,
  kind text not null default 'general', creditor text not null, enforcer text not null default '', case_no text not null default '', iban text,
  total int not null default 0, monthly int not null default 0, children boolean not null default false, received date not null,
  active boolean not null default true, note text, created_at timestamptz default now());
alter table pay_items add column if not exists garnish_id int;
create table if not exists trips (id serial primary key, employee_id int not null references employees(id), order_no text not null default '',
  destination text not null, abroad boolean not null default false, purpose text not null default '', date_from date not null, date_to date not null,
  days numeric not null default 1, daily_rate int not null default 2045, lodging int not null default 0, travel int not null default 0, other int not null default 0,
  advance int not null default 0, advance_payment_id int, report_date date, settle_payment_id int, money_account text not null default '501',
  created_at timestamptz default now());
`;
const ready = new WeakSet<object>();
export async function ensureMore(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(MORE_DDL);
  ready.add(pg);
}

// ---------- Запори ----------
/**
 * Колко може да се удържи от месечното нетно възнаграждение по запор (чл. 446, ал. 1 ГПК), спрямо МРЗ:
 * до МРЗ – 1/10 (1/20 при деца); от МРЗ до 2 МРЗ – 1/3 (1/4); от 2 до 4 МРЗ – 1/2 (1/3);
 * над 4 МРЗ – разликата над 4 МРЗ изцяло, а за 4 МРЗ – по предходната точка.
 * Нетното е след данъците и осигуровките. За издръжка (ал. 2) тези ограничения не важат.
 */
export function garnishLimit(net: number, minWage: number, children: boolean): number {
  if (net <= 0) return 0;
  const r = Math.round;
  if (net <= minWage) return r(net * (children ? 1 / 20 : 1 / 10));
  if (net <= 2 * minWage) return r(net * (children ? 1 / 4 : 1 / 3));
  if (net <= 4 * minWage) return r(net * (children ? 1 / 3 : 1 / 2));
  return net - 4 * minWage + r(4 * minWage * (children ? 1 / 3 : 1 / 2));
}

export type Garnish = { id: number; employee_id: number; kind: "general" | "alimony"; creditor: string; enforcer: string; case_no: string; iban: string | null;
  total: number; monthly: number; children: boolean; received: string; active: boolean; note: string | null; withheld: number };

/**
 * Разпределя удръжките за месеца по запорите на един служител. Издръжката (kind alimony) е с месечната сума по решението.
 * Останалите запори делят лимита по чл. 446 по реда на получаване, до остатъка на всеки.
 */
export function splitGarnish(net: number, minWage: number, list: Garnish[]): { id: number; amount: number }[] {
  const out: { id: number; amount: number }[] = [];
  let left = net;
  for (const g of list.filter((g) => g.active && g.kind === "alimony")) {
    const a = Math.max(0, Math.min(g.monthly, left));
    if (a) { out.push({ id: g.id, amount: a }); left -= a; }
  }
  const gen = list.filter((g) => g.active && g.kind !== "alimony" && g.total - g.withheld > 0).sort((a, b) => a.received.localeCompare(b.received));
  let limit = garnishLimit(left, minWage, gen.some((g) => g.children));
  for (const g of gen) {
    const a = Math.max(0, Math.min(limit, g.total - g.withheld, g.monthly > 0 ? g.monthly : Infinity));
    if (a) { out.push({ id: g.id, amount: a }); limit -= a; }
  }
  return out;
}

export async function listGarnish(pg: Q, employeeId?: number): Promise<Garnish[]> {
  await ensureMore(pg);
  return (await pg.query<Garnish>(
    `select g.id, g.employee_id, g.kind, g.creditor, g.enforcer, g.case_no, g.iban, g.total, g.monthly, g.children, g.received::text, g.active, g.note,
      coalesce((select sum(amount) from pay_items p where p.garnish_id=g.id),0)::int withheld
     from garnishments g ${employeeId ? "where g.employee_id=$1" : ""} order by g.active desc, g.received`, employeeId ? [employeeId] : [])).rows;
}

// ---------- Командировки ----------
/** Дневни в страната (чл. 15 от Наредбата: 40 лв. = 20,45 €). В чужбина – по приложението към Наредбата за държавата. */
export const DAILY_BG = 2045;
export type Trip = { id: number; employee_id: number; name: string; order_no: string; destination: string; abroad: boolean; purpose: string; date_from: string; date_to: string;
  days: number; daily_rate: number; lodging: number; travel: number; other: number; advance: number; advance_payment_id: number | null; report_date: string | null;
  settle_payment_id: number | null; money_account: string };
export const tripCost = (t: Pick<Trip, "days" | "daily_rate" | "lodging" | "travel" | "other">) => {
  const perDiem = Math.round(Number(t.days) * t.daily_rate);
  return { perDiem, total: perDiem + t.lodging + t.travel + t.other };
};
export async function listTrips(pg: Q, id?: number): Promise<Trip[]> {
  await ensureMore(pg);
  return (await pg.query<Trip>(
    `select t.id, t.employee_id, e.name, t.order_no, t.destination, t.abroad, t.purpose, t.date_from::text, t.date_to::text, t.days::float days, t.daily_rate, t.lodging, t.travel, t.other,
      t.advance, t.advance_payment_id, t.report_date::text, t.settle_payment_id, t.money_account
     from trips t join employees e on e.id=t.employee_id ${id ? "where t.id=$1" : ""} order by t.date_from desc, t.id desc`, id ? [id] : [])).rows;
}
