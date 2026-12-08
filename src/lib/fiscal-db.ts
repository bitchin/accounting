import "server-only";
// Запис и осчетоводяване на отчет от касов апарат.
import type { PGlite } from "@electric-sql/pglite";
import { audit, createPayment, post, unpost, vatLocked } from "./db";
import { vatMonthHref } from "./places";
import { fiscalProblems, fiscalTotals, REVENUE_ACCOUNTS, type FiscalAmounts } from "./fiscal";

export type FiscalInput = {
  device: string; fm: string; dateFrom: string; dateTo: string; firstBlock: string; lastBlock: string;
  amounts: FiscalAmounts; account: string; note: string;
};
export type FiscalRow = { id: number; device: string; fm: string; date_from: string; date_to: string; first_block: string; last_block: string; amounts: FiscalAmounts; account: string; note: string | null };
export const FISCAL_SELECT = "select id, device, fm, date_from::text, date_to::text, first_block, last_block, amounts, account, note from fiscal_reports";

/** Записва (нов или променен) отчет и го осчетоводява: Дт 501 (в брой) и 4981 (с карта, до превода от терминала) / Кт приходи и 4532. Връща id. */
export async function writeFiscal(t: Pick<PGlite, "query">, id: number | null, v: FiscalInput, by: string): Promise<number> {
  const isNew = !id;
  // фактури с касов бон: сумите им се вземат от самите фактури. Без изричен списък: всички издадени фактури
  // за периода, които не са отбелязани „Без касов бон“ (отметката на фактурата е единственият източник).
  const explicit = !!v.amounts.invoiceIds;
  const ids = explicit
    ? [...new Set(v.amounts.invoiceIds!.map(Number).filter((x) => Number.isInteger(x) && x > 0))]
    : (await fiscalInvoiceChoices(t, v.dateFrom, v.dateTo)).filter((i) => !i.no_receipt).map((i) => i.id);
  const invs = ids.length ? (await t.query<{ id: number; number: string; date: string; net: number; vat: number; paid: number; method: string }>(
    `select i.id, i.number, i.date::text, i.net, i.vat, i.payment_method method, coalesce((select sum(amount) from payments p where p.invoice_id=i.id and p.direction='in' and (p.fiscal_id is null or p.fiscal_id<>$2)),0)::int paid
     from invoices i where i.id = any($1::int[]) and i.kind='out' and i.annulled_at is null order by i.date, i.number`, [ids, id ?? 0])).rows : [];
  v = { ...v, amounts: { ...v.amounts, invoiceIds: invs.map((i) => i.id), invoicedBase: invs.reduce((s, i) => s + i.net, 0), invoicedVat: invs.reduce((s, i) => s + i.vat, 0) } };
  // фактурите с касов бон, платени с карта, са и в картовата сума на отчета: тя се води само веднъж (при плащането на фактурата)
  const invCard = invs.filter((i) => i.method === "card").reduce((s, i) => s + i.net + i.vat, 0);
  if (!v.amounts.platformManual) {
    // платено през платформите: колкото са превели в банката плюс фактурите им, удържани от преводите (само в един отчет за периода)
    const first = (await t.query<{ id: number }>("select id from fiscal_reports where date_from<=$2 and date_to>=$1 order by id limit 1", [v.dateFrom, v.dateTo])).rows[0];
    const auto = first && id !== first.id ? 0 : await platformTotal(t, v.dateFrom, v.dateTo);
    const room = Math.max(0, fiscalTotals({ ...v.amounts, platform: 0 }).total - Math.max(0, v.amounts.card - invCard));
    v = { ...v, amounts: { ...v.amounts, platform: Math.min(auto, room) } };
  }
  const posting = { ...v.amounts, card: Math.max(0, v.amounts.card - invCard) };
  const problems2 = fiscalProblems(posting, { from: v.dateFrom, to: v.dateTo });
  if (problems2.length) throw new Error(problems2[0]);
  const account = REVENUE_ACCOUNTS.some(([a]) => a === v.account) ? v.account : "704";
  if (await vatLocked(t, v.dateTo)) throw new Error(`ДДС месецът на отчета е приключен. Отворете го отново от раздел [ДДС](${vatMonthHref(v.dateTo)}), ако наистина трябва.`);
  // същият касов апарат за застъпващ се период: почти сигурно двойно въвеждане
  const dup = (await t.query<{ id: number }>(
    "select id from fiscal_reports where id<>$1 and device=$2 and $2<>'' and date_from<=$4 and date_to>=$3 limit 1", [id ?? 0, v.device, v.dateFrom, v.dateTo])).rows[0];
  if (dup) throw new Error(`За касов апарат ${v.device} вече има отчет за част от този период (№ ${dup.id}). Отворете него, вместо да въвеждате втори.`);
  const vals = [v.device.trim(), v.fm.trim(), v.dateFrom, v.dateTo, v.firstBlock.trim(), v.lastBlock.trim(), JSON.stringify(v.amounts), account, v.note.trim() || null];
  if (id) {
    const old = (await t.query<{ date_to: string }>("select date_to::text from fiscal_reports where id=$1", [id])).rows[0];
    if (!old) throw new Error("Отчетът не е намерен.");
    if (await vatLocked(t, old.date_to)) throw new Error("ДДС месецът на отчета е приключен.");
    await unpost(t, "fiscal", id);
    await dropFiscalPayments(t, id);
    await t.query("update fiscal_reports set device=$2, fm=$3, date_from=$4, date_to=$5, first_block=$6, last_block=$7, amounts=$8, account=$9, note=$10 where id=$1", [id, ...vals]);
  } else {
    id = (await t.query<{ id: number }>("insert into fiscal_reports (device, fm, date_from, date_to, first_block, last_block, amounts, account, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", vals)).rows[0].id;
  }
  const x = fiscalTotals({ ...v.amounts, card: Math.max(0, v.amounts.card - invCard) });
  const bg = (d: string) => d.split("-").reverse().join(".");
  await post(t, v.dateTo, "fiscal", id, `Продажби през касов апарат ${v.device} за ${bg(v.dateFrom)}–${bg(v.dateTo)}`.replace(/\s+/g, " "),
    [["501", x.cash, 0], ["4981", x.card, 0], ["4982", x.platform, 0], [account, 0, x.base], ["4532", 0, x.vat]]);
  // отметнатите в отчета имат касов бон, неотметнатите от периода са „без касов бон“ (на фактурата пише така)
  if (explicit) {
    const all = (await fiscalInvoiceChoices(t, v.dateFrom, v.dateTo)).map((i) => i.id);
    const chosen = new Set(invs.map((i) => i.id));
    for (const iid of all) await t.query("update invoices set no_receipt=$2 where id=$1", [iid, !chosen.has(iid)]);
  }
  // платени на касата с касов бон: в брой (Дт 501 / Кт 411) или с карта (Дт 4981 / Кт 411, до превода от терминала).
  // Платените по банка или онлайн не се записват тук: засичат се с банковото извлечение.
  for (const i of invs) {
    const rest = i.net + i.vat - i.paid;
    if (rest <= 0 || (i.method !== "cash" && i.method !== "card")) continue;
    const card = i.method === "card";
    const pid = await createPayment(t, { date: i.date, direction: "in", amount: rest, description: `Фактура ${i.number}: платена ${card ? "с карта" : "в брой"}, касов бон (${v.device || "касов апарат"})`, invoiceId: i.id, moneyAccount: card ? "4981" : "501" });
    await t.query("update payments set fiscal_id=$2 where id=$1", [pid, id]);
  }
  await audit(t, isNew ? "create" : "update", "fiscal", id, { device: v.device, from: v.dateFrom, to: v.dateTo, total: x.total, vat: x.vat, by });
  return id;
}

/** Плащанията, записани от отчета (фактури с касов бон): махат се при промяна или изтриване на отчета. */
export async function dropFiscalPayments(t: Pick<PGlite, "query">, fiscalId: number) {
  for (const p of (await t.query<{ id: number }>("select id from payments where fiscal_id=$1", [fiscalId])).rows) {
    await unpost(t as Parameters<typeof unpost>[0], "payment", p.id);
    await t.query("delete from payments where id=$1", [p.id]);
  }
}

/** Издадените фактури за периода на отчета: от тях се отбелязват тези с касов бон. */
export async function fiscalInvoiceChoices(pg: Pick<PGlite, "query">, from: string, to: string) {
  return (await pg.query<{ id: number; number: string; date: string; party: string; net: number; vat: number; payment_method: string; no_receipt: boolean }>(
    `select i.id, i.number, i.date::text, p.name party, i.net, i.vat, i.payment_method, i.no_receipt from invoices i join parties p on p.id=i.party_id
     where i.kind='out' and i.annulled_at is null and i.doc_type='invoice' and i.date between $1 and $2 order by i.date, i.number`, [from, to])).rows;
}

export type ReceiptInvoice = { number: string; date: string; base: number; vat: number };

/** Издадените фактури (частта им по 20%) за периода, за които е издаден и касов бон: всички без отбелязаните „без касов бон“.
 *  Тези продажби са и в оборота на касовия апарат, и в дневника като фактури, затова се изваждат от отчета. */
export async function receiptInvoices(t: Pick<PGlite, "query">, from: string, to: string): Promise<ReceiptInvoice[]> {
  return (await t.query<ReceiptInvoice>(`
    select i.number, i.date::text, sum(l.net)::int base, sum(l.vat)::int vat
    from invoices i join invoice_lines l on l.invoice_id=i.id
    where i.kind='out' and i.annulled_at is null and not i.no_receipt and l.vat_rate=20 and i.date between $1 and $2
    group by i.id, i.number, i.date order by i.date, i.number`, [from, to])).rows;
}

export async function invoicedWithReceipt(t: Pick<PGlite, "query">, from: string, to: string) {
  const list = await receiptInvoices(t, from, to);
  return { base: list.reduce((a, r) => a + r.base, 0), vat: list.reduce((a, r) => a + r.vat, 0), numbers: list.map((r) => r.number) };
}

/**
 * Преизчислява отчетите от касовия апарат, чийто период съдържа датата (след промяна на издадена фактура:
 * нова, редактирана, „Без касов бон“, анулирана, сменена посока). Приключените по ДДС месеци не се пипат.
 */
/** Парите от поръчки през платформите за периода: преводите им в банката (Кт 4982) + удържаните им фактури (Дт 401 / Кт 4982). */
export async function platformTotal(t: Pick<PGlite, "query">, from: string, to: string): Promise<number> {
  return (await t.query<{ s: number }>(`select coalesce(sum(amount),0)::int s from payments where date between $1 and $2 and (
    (money_account like '50%' and direction='in' and counter_account='4982' and invoice_id is null) or (money_account='4982' and direction='out'))`, [from, to])).rows[0].s;
}

export async function refreshFiscalFor(t: Pick<PGlite, "query">, ...dates: string[]) {
  const ds = dates.filter(Boolean);
  if (!ds.length) return;
  const rows = (await t.query<FiscalRow>(`${FISCAL_SELECT} where exists (select 1 from unnest($1::date[]) d where d between date_from and date_to) order by id`, [ds])).rows;
  for (const r of rows) {
    if (await vatLocked(t, r.date_to)) continue;
    const { invoiceIds: _ids, invoicedBase: _b, invoicedVat: _v, ...amounts } = r.amounts;
    void _ids; void _b; void _v;
    await writeFiscal(t, r.id, { device: r.device, fm: r.fm, dateFrom: r.date_from, dateTo: r.date_to, firstBlock: r.first_block, lastBlock: r.last_block,
      amounts: { ...amounts, invoicedBase: 0, invoicedVat: 0 }, account: r.account, note: r.note ?? "" }, "auto");
  }
}

/** Плащанията „в брой с касов бон“ по фактурата се махат (напр. преди анулиране); отчетът се преизчислява после. */
export async function dropInvoiceFiscalPayments(t: Pick<PGlite, "query">, invoiceId: number) {
  for (const p of (await t.query<{ id: number }>("select id from payments where invoice_id=$1 and fiscal_id is not null", [invoiceId])).rows) {
    await unpost(t as Parameters<typeof unpost>[0], "payment", p.id);
    await t.query("delete from payments where id=$1", [p.id]);
  }
}

/** Еднократно при стартиране: старите отчети (записани без списък) се преизчисляват по отметките на фактурите. */
export async function refreshAllFiscalOnce(pg: Pick<PGlite, "query">) {
  await pg.query("create table if not exists app_flags (key text primary key)");
  if ((await pg.query("select 1 from app_flags where key='fiscal_auto_v3'")).rows.length) return;
  const dates = (await pg.query<{ d: string }>("select date_to::text d from fiscal_reports")).rows.map((r) => r.d);
  await (pg as PGlite).transaction(async (t) => {
    // v3: по-рано отчетът сам сменяше начина на плащане на фактурите с касов бон на „в брой“; те са платени с карта
    if (!(await t.query("select 1 from app_flags where key='fiscal_auto_v2'")).rows.length) await t.query("insert into app_flags values ('fiscal_auto_v2') on conflict do nothing");
    else await t.query("update invoices set payment_method='card' where payment_method='cash' and id in (select invoice_id from payments where fiscal_id is not null)");
    await refreshFiscalFor(t, ...dates);
    await t.query("insert into app_flags values ('fiscal_auto_v3') on conflict do nothing");
  });
}
