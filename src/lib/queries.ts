import "server-only";
import { db } from "./db";
import { todayIso } from "./format";
import { improvementsMap, type Improvement } from "./assets";
import { computeMonth, workdaysBetween, type EmpIn, type LeaveIn } from "./payroll";
import { avgDailyBefore, loadPayrollInputs, readSnapshot, snapshotOldApproved } from "./payroll-ext";
import { leaveBalance } from "./leave-balance";

export const NOW = {
  get date() { return todayIso(); },
  get year() { return Number(todayIso().slice(0, 4)); },
  get month() { return Number(todayIso().slice(5, 7)); },
};

export async function saldo(code: string) {
  const pg = await db();
  const { rows } = await pg.query<{ d: number; c: number }>("select coalesce(sum(debit),0)::int d, coalesce(sum(credit),0)::int c from journal_lines where account like $1 || '%'", [code]);
  return rows[0].d - rows[0].c;
}

export async function vatForMonth(y: number, m: number) {
  const pg = await db();
  const { rows } = await pg.query<{ sales: number; purchases: number }>(`
    select coalesce(sum(case when l.account='4532' then l.credit-l.debit end),0)::int sales,
           coalesce(sum(case when l.account='4531' then l.debit-l.credit end),0)::int purchases
    from journal_lines l join journal j on j.id=l.entry_id
    where j.doc_type<>'vat_close' and extract(year from j.date)=$1 and extract(month from j.date)=$2`, [y, m]);
  return { ...rows[0], due: rows[0].sales - rows[0].purchases };
}

/** paid включва и намалението от кредитни известия към фактурата (credited), за да е вярно „остава за плащане“ навсякъде. */
export type InvoiceRow = { id: number; kind: "out" | "in"; number: string; party: string; country: string; date: string; due: string; description: string; category: string; net: number; vat: number; vat_rate: number; paid: number; credited: number; doc_type: "invoice" | "credit" | "debit"; rc_type: "vop" | "services" | "163a" | null; annulled: boolean; status: "paid" | "open" | "overdue" };
const CREDITED = "coalesce((select -sum(c.net+c.vat) from invoices c where c.ref_invoice_id=i.id and c.doc_type='credit' and c.annulled_at is null),0)::int credited";
/** Анулираните документи се показват само ако е поискано изрично (списъкът с фактури); навсякъде другаде ги няма. */
export async function listInvoices(kind?: "out" | "in", opts: { withAnnulled?: boolean } = {}): Promise<InvoiceRow[]> {
  const pg = await db();
  const where = [kind ? "i.kind=$1" : "", opts.withAnnulled ? "" : "i.annulled_at is null"].filter(Boolean);
  const { rows } = await pg.query<Omit<InvoiceRow, "status">>(`
    select i.id, i.kind, i.number, p.name party, p.country, i.date::text, i.due::text, i.description, i.category, i.net, i.vat, i.vat_rate, i.doc_type, i.rc_type, i.annulled_at is not null annulled,
      (coalesce((select sum(amount) from payments where invoice_id=i.id),0) + coalesce((select sum(o.amount) from offsets o where o.out_invoice_id=i.id or o.in_invoice_id=i.id),0))::int paid, ${CREDITED}
    from invoices i join parties p on p.id=i.party_id ${where.length ? `where ${where.join(" and ")}` : ""} order by i.date desc, i.id desc`, kind ? [kind] : []);
  return rows.map((r) => ({ ...r, paid: r.paid + r.credited, status: r.paid + r.credited >= r.net + r.vat ? "paid" : r.due < NOW.date ? "overdue" : "open" }));
}

export async function listParties() {
  const pg = await db();
  return (await pg.query<{ id: number; name: string; country: string; pay_days: number | null; default_category: string | null; discount_pct: number }>("select id, name, country, pay_days, default_category, discount_pct::float8 discount_pct from parties order by name")).rows;
}

export type PaymentRow = { id: number; date: string; direction: "in" | "out"; amount: number; description: string; invoice_number: string | null; party: string | null; counter_account?: string | null; invoice_id?: number | null };
export async function listPayments(moneyAccount: string = "503"): Promise<PaymentRow[]> {
  const pg = await db();
  // прехвърлянията между собствени сметки (банка, каса, други банкови сметки) се виждат и от двете страни, с обърната посока
  return (await pg.query<PaymentRow>(`
    select pm.id, pm.date::text,
      case when pm.money_account=$1 then pm.direction when pm.direction='in' then 'out' else 'in' end direction,
      pm.amount, pm.description, i.number invoice_number, p.name party, pm.counter_account, pm.invoice_id
    from payments pm left join invoices i on i.id=pm.invoice_id left join parties p on p.id=i.party_id
    where pm.money_account=$1 or (pm.money_account like '50%' and pm.counter_account=$1) order by pm.date desc, pm.id desc`, [moneyAccount])).rows;
}

export async function profitByMonth() {
  const pg = await db();
  const { rows } = await pg.query<{ ym: string; income: number; expense: number }>(`
    select to_char(j.date,'YYYY-MM') ym,
      coalesce(sum(case when a.type='I' then l.credit-l.debit end),0)::int income,
      coalesce(sum(case when a.type='X' then l.debit-l.credit end),0)::int expense
    from journal_lines l join journal j on j.id=l.entry_id join accounts a on a.code=l.account
    where a.type in ('I','X') group by 1 order by 1`);
  return rows;
}
export async function byAccountForMonth(ym: string) {
  const pg = await db();
  return (await pg.query<{ code: string; name: string; type: string; amount: number }>(`
    select a.code, a.name, a.type, sum(case when a.type='I' then l.credit-l.debit else l.debit-l.credit end)::int amount
    from journal_lines l join journal j on j.id=l.entry_id join accounts a on a.code=l.account
    where a.type in ('I','X') and to_char(j.date,'YYYY-MM')=$1 group by 1,2,3 order by a.type desc, 1`, [ym])).rows;
}

export async function trialBalance() {
  const pg = await db();
  return (await pg.query<{ code: string; name: string; type: string; debit: number; credit: number }>(`
    select a.code, a.name, a.type, coalesce(sum(l.debit),0)::int debit, coalesce(sum(l.credit),0)::int credit
    from accounts a left join journal_lines l on l.account=a.code group by 1,2,3 order by 1`)).rows;
}

export async function journalEntries(limit = 60) {
  const pg = await db();
  const { rows: entries } = await pg.query<{ id: number; date: string; doc_type: string; description: string }>("select id, date::text, doc_type, description from journal order by date desc, id desc limit $1", [limit]);
  const ids = entries.map((e) => e.id);
  const { rows: lines } = ids.length ? await pg.query<{ entry_id: number; account: string; name: string; debit: number; credit: number }>(
    `select l.entry_id, l.account, a.name, l.debit, l.credit from journal_lines l join accounts a on a.code=l.account where l.entry_id = any($1::int[]) order by l.id`, [ids]) : { rows: [] };
  return entries.map((e) => ({ ...e, lines: lines.filter((l) => l.entry_id === e.id) }));
}

export type EmployeeRow = EmpIn & { prior_months: number; class_pct: number; iban: string | null; egn: string; role: string; hours: number; leave_per_year: number; leave_carry: number; leave_carry_year: number | null; used: number; end_reason: string | null; notified_at: string | null; end_notified_at: string | null };
export async function listEmployees(): Promise<EmployeeRow[]> {
  const pg = await db();
  return (await pg.query<EmployeeRow>(`
    select e.id, e.name, e.egn, e.role, e.gross, e.prior_months, e.class_pct::float class_pct, e.iban, e.hours, e.leave_per_year, e.leave_carry, e.leave_carry_year, e.start_date::text, e.end_date::text, e.end_reason, e.notified_at::text, e.end_notified_at::text,
      coalesce((select sum((select count(*) from generate_series(l.date_from, l.date_to, interval '1 day') d where extract(isodow from d) < 6)) from leaves l
        where l.employee_id=e.id and l.kind='paid' and extract(year from l.date_from)=${NOW.year}),0)::int used
    from employees e order by e.start_date`)).rows;
}
export async function getEmployee(id: number) {
  return (await listEmployees()).find((e) => e.id === id) ?? null;
}
export async function listLeaves(employeeId?: number) {
  const pg = await db();
  return (await pg.query<LeaveIn & { id: number; note: string | null; sheet_no: string | null; sick_reason: string | null; noi_sent: string | null }>(
    `select id, employee_id, kind, date_from::text, date_to::text, note, sheet_no, sick_reason, noi_sent::text from leaves ${employeeId ? "where employee_id=$1" : ""} order by date_from desc`, employeeId ? [employeeId] : [])).rows;
}

/**
 * Заплатите за месеца. Одобреният месец се чете от запазената ведомост (не се изчислява наново, така промяна на
 * служителя или на ставките не променя вече одобреното и подаденото). Неодобреният се изчислява с текущите данни.
 * legacy: ведомостта е записана при обновяването от месец, одобрен по-рано, и трябва да се прегледа.
 */
export async function payrollMonth(y: number, m: number) {
  const pg = await db();
  await snapshotOldApproved(pg);
  const { emps, leaves: lv, items, opts } = await loadPayrollInputs(pg, y, m);
  const run = (await pg.query<{ approved_at: string | null; paid_on: string | null }>("select approved_at::text, paid_on::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
  const base = { items, approved: !!run?.approved_at, paidOn: run?.paid_on ?? null, rates: opts.rates! };
  if (run?.approved_at) {
    const snap = await readSnapshot(pg, y, m);
    if (snap) return { ...base, lines: snap.lines, legacy: snap.legacy, saved: true };
  }
  return { ...base, lines: computeMonth(emps, lv, y, m, items, opts), legacy: false, saved: false };
}

export function statusToday(e: EmpIn, leaves: LeaveIn[]): "active" | "starting" | "sick" | "leave" {
  if (e.start_date > NOW.date) return "starting";
  const l = leaves.find((l) => l.employee_id === e.id && l.date_from <= NOW.date && l.date_to >= NOW.date);
  return l ? (l.kind === "sick" ? "sick" : "leave") : "active";
}

export async function getInvoice(id: number) {
  const pg = await db();
  const r = (await pg.query<Omit<InvoiceRow, "status"> & { party_id: number; eik: string | null; vat_no: string | null; ref_invoice_id: number | null; rc_vat: number; protocol_no: string | null; vat_reason: string | null; currency: string; fx_rate: number; cur_total: number | null; partial_credit: boolean; payment_method: string; no_receipt: boolean; tax_date: string | null; annulled_on: string | null; annul_reason: string | null }>(`
    select i.id, i.kind, i.number, i.party_id, p.name party, p.country, p.eik, p.vat_no, i.date::text, i.due::text, i.description, i.category, i.net, i.vat, i.vat_rate,
      i.doc_type, i.ref_invoice_id, i.rc_type, i.rc_vat, i.protocol_no, i.vat_reason, i.currency, i.fx_rate::float fx_rate, i.cur_total, i.partial_credit, i.payment_method, i.no_receipt,
      to_char(i.tax_date, 'YYYY-MM-DD') tax_date, i.annulled_at is not null annulled, to_char(i.annulled_at, 'YYYY-MM-DD') annulled_on, i.annul_reason,
      (coalesce((select sum(amount) from payments where invoice_id=i.id),0) + coalesce((select sum(o.amount) from offsets o where o.out_invoice_id=i.id or o.in_invoice_id=i.id),0))::int paid, ${CREDITED}
    from invoices i join parties p on p.id=i.party_id where i.id=$1`, [id])).rows[0];
  if (!r) return null;
  // paid тук е само платеното по банка/каса; credited е отделно.
  const status: InvoiceRow["status"] = r.paid + r.credited >= r.net + r.vat ? "paid" : r.due < NOW.date ? "overdue" : "open";
  const lines = (await pg.query<{ pos: number; description: string; unit: string; qty: string; price: number; vat_rate: number; vat_reason: string | null; category: string; net: number; vat: number; cur_price: number | null; item_id: number | null; discount_pct: string }>(
    "select pos, description, unit, qty::text, price, vat_rate, vat_reason, category, net, vat, cur_price, item_id, discount_pct::text from invoice_lines where invoice_id=$1 order by pos, id", [id])).rows
    .map((l) => ({ ...l, qty: Number(l.qty), discount_pct: Number(l.discount_pct) }));
  const notes = (await pg.query<{ id: number; number: string; date: string; doc_type: string; net: number; vat: number; annulled: boolean }>(
    "select id, number, date::text, doc_type, net, vat, annulled_at is not null annulled from invoices where ref_invoice_id=$1 order by date, id", [id])).rows;
  const ref = r.ref_invoice_id ? (await pg.query<{ id: number; number: string; date: string }>("select id, number, date::text from invoices where id=$1", [r.ref_invoice_id])).rows[0] ?? null : null;
  const payments = (await pg.query<{ id: number; date: string; amount: number; description: string; fiscal_id: number | null }>("select id, date::text, amount, description, fiscal_id from payments where invoice_id=$1 order by date", [id])).rows;
  const [y, m] = r.date.split("-").map(Number);
  const locked = (await pg.query("select 1 from vat_periods where year=$1 and month=$2", [y, m])).rows.length > 0;
  return { ...r, status, payments, locked, lines, notes, ref, entries: await docEntries("invoice", id) };
}

export async function docEntries(docType: string, docId: number) {
  const pg = await db();
  return (await pg.query<{ account: string; name: string; debit: number; credit: number }>(`
    select l.account, a.name, l.debit, l.credit from journal j join journal_lines l on l.entry_id=j.id join accounts a on a.code=l.account
    where j.doc_type=$1 and j.doc_id=$2 order by j.id, l.id`, [docType, docId])).rows;
}

export async function getPayment(id: number) {
  const pg = await db();
  const r = (await pg.query<{ id: number; date: string; direction: "in" | "out"; amount: number; description: string; invoice_id: number | null; counter_account: string | null; invoice_number: string | null; party: string | null; money_account: string; receipt_no: string | null }>(`
    select pm.id, pm.money_account, pm.receipt_no, pm.date::text, pm.direction, pm.amount, pm.description, pm.invoice_id, pm.counter_account, i.number invoice_number, p.name party
    from payments pm left join invoices i on i.id=pm.invoice_id left join parties p on p.id=i.party_id where pm.id=$1`, [id])).rows[0];
  return r ? { ...r, entries: await docEntries("payment", id) } : null;
}

export type PartyFull = { id: number; name: string; eik: string | null; vat_no: string | null; country: string; invoices: number; address: string | null; email: string | null; phone: string | null;
  mol: string | null; iban: string | null; bank: string | null; pay_days: number | null; default_category: string | null; note: string | null; discount_pct: number };
export async function listPartiesFull(): Promise<PartyFull[]> {
  const pg = await db();
  return (await pg.query<PartyFull>(`
    select p.id, p.name, p.eik, p.vat_no, p.country, (select count(*) from invoices i where i.party_id=p.id)::int invoices,
      p.address, p.email, p.phone, p.mol, p.iban, p.bank, p.pay_days, p.default_category, p.note, p.discount_pct::float8 discount_pct from parties p order by p.name`)).rows;
}

// ---------- Дълготрайни активи ----------
export type AssetRow = { id: number; name: string; category: string; account: string; acquired_on: string; cost: number; years: number; inventory_no: string; invoice_id: number | null; disposed_on: string | null; depr: number; tax_depr: number; invoice_number: string | null; party: string | null;
  location: string; responsible: string; sale_invoice_id: number | null; dispose_reason: string | null; improvements: Improvement[] };
export async function listAssets(): Promise<AssetRow[]> {
  const pg = await db();
  const imps = await improvementsMap(pg);
  const rows = (await pg.query<AssetRow>(`
    select a.id, a.name, a.category, a.account, a.acquired_on::text, a.cost, a.years, coalesce(a.inventory_no,'') inventory_no, a.invoice_id, a.disposed_on::text,
      coalesce((select sum(amount) from depr_lines d where d.asset_id=a.id),0)::int depr,
      coalesce((select sum(tax_amount) from depr_lines d where d.asset_id=a.id),0)::int tax_depr,
      i.number invoice_number, p.name party, coalesce(a.location,'') location, coalesce(a.responsible,'') responsible, a.sale_invoice_id, a.dispose_reason
    from assets a left join invoices i on i.id=a.invoice_id left join parties p on p.id=i.party_id order by a.acquired_on desc, a.id desc`)).rows;
  return rows.map((r) => ({ ...r, improvements: imps.get(r.id) ?? [] }));
}
export async function getAsset(id: number) {
  return (await listAssets()).find((a) => a.id === id) ?? null;
}
export async function deprRuns() {
  const pg = await db();
  return (await pg.query<{ year: number; month: number; total: number }>(`
    select r.year, r.month, coalesce((select sum(amount) from depr_lines d where d.year=r.year and d.month=r.month),0)::int total
    from depr_runs r order by r.year desc, r.month desc`)).rows;
}
/** Следващият месец за начисляване на амортизация, или null ако всичко до текущия месец е начислено. */
export async function nextDeprMonth(): Promise<[number, number] | null> {
  const pg = await db();
  const last = (await pg.query<{ k: number | null }>("select max(year*12+month-1) k from depr_runs")).rows[0].k;
  const first = (await pg.query<{ k: number | null }>("select min(extract(year from acquired_on)*12+extract(month from acquired_on))::int k from assets")).rows[0].k;
  const next = last != null ? last + 1 : first;
  if (next == null || next > NOW.year * 12 + NOW.month - 1) return null;
  return [Math.floor(next / 12), (next % 12) + 1];
}
export async function purchaseInvoicesForAssets() {
  const pg = await db();
  return (await pg.query<{ id: number; number: string; date: string; description: string; net: number; category: string; party: string }>(`
    select i.id, i.number, i.date::text, i.description, i.net, i.category, p.name party from invoices i join parties p on p.id=i.party_id
    where i.kind='in' and not exists (select 1 from assets a where a.invoice_id=i.id) order by (i.category='asset') desc, i.date desc`)).rows;
}

// ---------- Фирма ----------
export type CompanySettings = { name: string; eik: string; vat_no: string; vat_registered: boolean; address: string; manager: string; owner: string; iban: string; bank: string; accountant: string; email: string; phone: string };
export async function getCompany(): Promise<CompanySettings> {
  const pg = await db();
  const r = (await pg.query<CompanySettings>("select name, eik, vat_no, vat_registered, address, manager, owner, iban, bank, accountant, email, phone from settings where id=1")).rows[0];
  return r ?? { name: "", eik: "", vat_no: "", vat_registered: false, address: "", manager: "", owner: "", iban: "", bank: "", accountant: "", email: "", phone: "" };
}

/** Болнични, които още не са подадени в НОИ. */
export async function sickToReport() {
  const pg = await db();
  return (await pg.query<{ id: number; employee_id: number; name: string; date_from: string; date_to: string }>(
    "select l.id, l.employee_id, e.name, l.date_from::text, l.date_to::text from leaves l join employees e on e.id=l.employee_id where l.kind='sick' and l.noi_sent is null and l.date_from <= $1 order by l.date_from", [NOW.date])).rows;
}

/** Отпуск по години и данни за окончателния разчет на служител. */
export async function employeeLeaveInfo(e: EmployeeRow) {
  const pg = await db();
  const taken = (await pg.query<{ date_from: string; date_to: string }>("select date_from::text, date_to::text from leaves where employee_id=$1 and kind='paid' order by date_from", [e.id])).rows;
  const asOf = e.end_date && e.end_date < NOW.date ? e.end_date : NOW.date;
  const bal = leaveBalance(e, taken, e.end_date ?? asOf);
  let avgDaily = 0;
  if (e.end_date) {
    const [y, m] = e.end_date.split("-").map(Number);
    avgDaily = (await avgDailyBefore(pg, y, m)).get(e.id) ?? 0;
    if (!avgDaily) { const wd = workdaysBetween(`${e.end_date.slice(0, 7)}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)); avgDaily = e.gross / Math.max(1, wd); }
  }
  return { ...bal, avgDaily };
}

/** Облагаем оборот по месеци (издадени фактури и известия без анулираните) за проследяване на прага за регистрация по ДДС. */
export async function monthlyTurnover(): Promise<Record<string, number>> {
  const pg = await db();
  const rows = (await pg.query<{ m: string; s: number }>(
    "select to_char(date,'YYYY-MM') m, sum(net)::int s from invoices where kind='out' and annulled_at is null and doc_type in ('invoice','credit','debit') and coalesce(vat_reason,'') not in ('exempt') group by 1")).rows;
  return Object.fromEntries(rows.map((r) => [r.m, r.s]));
}
