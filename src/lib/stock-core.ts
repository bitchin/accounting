// Склад (СМЗ): движения, средно претеглена цена и осчетоводяване.
//
// Осчетоводяване (по Националния сметкоплан, както в масовите програми, напр. „Изписване на СМЗ“):
// - Доставка: Дт 302/303/304 / Кт сметката на фактурата (прекласифициране, ако фактурата вече е като разход),
//   Кт 401 (задължение към доставчик, фактурата идва по-късно) или Кт 498 (за уточнение).
// - Продажба: отчетната стойност се отписва по дебита на приходната сметка, така че тя показва
//   брутния марж: стоки Дт 704 / Кт 304, продукция Дт 702 / Кт 303. Материали, изписани за употреба: Дт 601 / Кт 302.
// - Производство: вложени материали Дт 611 / Кт 302; заприходена продукция по себестойност Дт 303 / Кт 611 (опростено, без труд).
// - Брак и липси: Дт 609 / Кт 30x. Излишъци при инвентаризация: Дт 30x / Кт 709.
// - Прехвърляне между складове: без счетоводен запис.
import type { PGlite } from "@electric-sql/pglite";
import { post, unpost } from "./db";
import { inventorySurplusValue } from "./stock-valuation";

export type Tx = Pick<PGlite, "query">;

export const ITEM_TYPES = { goods: { label: "Стока", account: "304", saleAcc: "704" }, material: { label: "Материал", account: "302", saleAcc: "601" }, product: { label: "Продукция", account: "303", saleAcc: "702" } } as const;
export type ItemType = keyof typeof ITEM_TYPES;
export const MOVE_TYPES = {
  receipt: "Доставка", sale: "Продажба / изписване", production: "Производство", scrap: "Брак и липси", inventory: "Инвентаризация", transfer: "Прехвърляне между складове",
} as const;
export type MoveType = keyof typeof MOVE_TYPES;

export class StockError extends Error {}

/** Наличност и стойност на артикул в склад (всички движения до момента). */
export async function onHand(t: Tx, itemId: number, warehouseId: number) {
  const r = (await t.query<{ q: string; v: string }>("select coalesce(sum(qty),0) q, coalesce(sum(amount),0) v from stock_move_lines where item_id=$1 and warehouse_id=$2", [itemId, warehouseId])).rows[0];
  return { qty: Number(r.q), value: Number(r.v) };
}

/** Изходяща стойност по средно претеглена цена; при изписване на цялото количество взема целия остатък. */
async function outValue(t: Tx, itemId: number, wh: number, qty: number, name: string) {
  const h = await onHand(t, itemId, wh);
  if (qty > h.qty + 1e-9) throw new StockError(`Няма достатъчно наличност от „${name}“: има ${fmtQ(h.qty)}, а искате ${fmtQ(qty)}.`);
  return Math.abs(qty - h.qty) < 1e-9 ? h.value : Math.round((h.value / h.qty) * qty);
}
export const fmtQ = (q: number) => q.toLocaleString("bg-BG", { maximumFractionDigits: 3 });

export type MoveLineIn = { itemId: number; qty: number; unitCost?: number; counted?: number };
export type MoveIn = { date: string; type: MoveType; warehouseId: number; toWarehouseId?: number | null; invoiceId?: number | null; source?: "invoice" | "401" | "498" | "auto"; note?: string;
  lines: MoveLineIn[]; output?: { itemId: number; qty: number } };

/** Създава движение, записва редовете и го осчетоводява. Хвърля StockError при грешка. */
export async function createMove(t: Tx, v: MoveIn): Promise<number> {
  const items = new Map((await t.query<{ id: number; name: string; type: ItemType }>("select id, name, type from stock_items")).rows.map((r) => [r.id, r]));
  const lines = v.lines.filter((l) => l.itemId && (l.qty > 0 || v.type === "inventory"));
  if (!lines.length && !(v.type === "production" && v.output)) throw new StockError("Добавете поне един артикул с количество.");
  for (const l of lines) if (!items.has(l.itemId)) throw new StockError("Непознат артикул.");
  const ids = [...lines.map((l) => l.itemId), ...(v.output ? [v.output.itemId] : [])];
  const last = (await t.query<{ d: string; name: string }>("select max(m.date)::text d, i.name from stock_move_lines l join stock_moves m on m.id=l.move_id join stock_items i on i.id=l.item_id where l.item_id = any($1::int[]) group by i.name order by 1 desc limit 1", [ids])).rows[0];
  if (last && last.d > v.date) throw new StockError(`За „${last.name}“ вече има движение на ${last.d.split("-").reverse().join(".")}. Въвеждайте движенията по ред на датите, за да е вярна средната цена.`);
  const id = (await t.query<{ id: number }>("insert into stock_moves (date, type, warehouse_id, to_warehouse_id, invoice_id, source, note) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [v.date, v.type, v.warehouseId, v.toWarehouseId ?? null, v.invoiceId ?? null, v.source ?? null, v.note ?? null])).rows[0].id;
  const add = (itemId: number, wh: number, qty: number, amount: number) =>
    t.query("insert into stock_move_lines (move_id, item_id, warehouse_id, qty, amount) values ($1,$2,$3,$4,$5)", [id, itemId, wh, qty, amount]);
  const gl: [string, number, number][] = [];
  const acc = (itemId: number) => ITEM_TYPES[items.get(itemId)!.type].account;
  const label = MOVE_TYPES[v.type];

  if (v.type === "receipt") {
    let credit = v.source === "401" ? "401" : "498";
    if (v.invoiceId) {
      const inv = (await t.query<{ category: string }>("select category from invoices where id=$1 and kind='in'", [v.invoiceId])).rows[0];
      if (!inv) throw new StockError("Фактурата за покупка не е намерена.");
      const { EXPENSE_CATS } = await import("./accounts");
      credit = EXPENSE_CATS.find((c) => c.key === inv.category)?.account ?? "609";
    }
    for (const l of lines) {
      const amount = Math.round(l.qty * (l.unitCost ?? 0));
      if (!(amount > 0)) throw new StockError(`Въведете доставна цена за „${items.get(l.itemId)!.name}“.`);
      await add(l.itemId, v.warehouseId, l.qty, amount);
      if (acc(l.itemId) !== credit) gl.push([acc(l.itemId), amount, 0], [credit, 0, amount]);
    }
  } else if (v.type === "sale" || v.type === "scrap") {
    for (const l of lines) {
      const it = items.get(l.itemId)!;
      const amount = await outValue(t, l.itemId, v.warehouseId, l.qty, it.name);
      await add(l.itemId, v.warehouseId, -l.qty, -amount);
      const debit = v.type === "scrap" ? "609" : ITEM_TYPES[it.type].saleAcc;
      gl.push([debit, amount, 0], [acc(l.itemId), 0, amount]);
    }
  } else if (v.type === "production") {
    if (!v.output || !(v.output.qty > 0) || items.get(v.output.itemId)?.type !== "product") throw new StockError("Изберете готовата продукция и количеството.");
    let total = 0;
    for (const l of lines) {
      const it = items.get(l.itemId)!;
      const amount = await outValue(t, l.itemId, v.warehouseId, l.qty, it.name);
      await add(l.itemId, v.warehouseId, -l.qty, -amount);
      gl.push(["611", amount, 0], [acc(l.itemId), 0, amount]);
      total += amount;
    }
    await add(v.output.itemId, v.warehouseId, v.output.qty, total);
    if (total) gl.push(["303", total, 0], ["611", 0, total]);
  } else if (v.type === "transfer") {
    if (!v.toWarehouseId || v.toWarehouseId === v.warehouseId) throw new StockError("Изберете друг склад, към който прехвърляте.");
    for (const l of lines) {
      const amount = await outValue(t, l.itemId, v.warehouseId, l.qty, items.get(l.itemId)!.name);
      await add(l.itemId, v.warehouseId, -l.qty, -amount);
      await add(l.itemId, v.toWarehouseId, l.qty, amount);
    }
  } else if (v.type === "inventory") {
    for (const l of lines) {
      if (l.counted == null || l.counted < 0) continue;
      const h = await onHand(t, l.itemId, v.warehouseId);
      const diff = l.counted - h.qty;
      if (Math.abs(diff) < 1e-9) continue;
      const avg = h.qty > 0 ? h.value / h.qty : 0;
      if (diff < 0) {
        const amount = await outValue(t, l.itemId, v.warehouseId, -diff, items.get(l.itemId)!.name);
        await add(l.itemId, v.warehouseId, diff, -amount);
        gl.push(["609", amount, 0], [acc(l.itemId), 0, amount]);
      } else {
        const amount = inventorySurplusValue(diff, avg, l.unitCost);
        if (amount === null) throw new StockError(`За „${items.get(l.itemId)!.name}“ въведете обоснована единична цена за излишъка; общата стойност трябва да е поне 0,01 €.`);
        await add(l.itemId, v.warehouseId, diff, amount);
        gl.push([acc(l.itemId), amount, 0], ["709", 0, amount]);
      }
    }
  }
  if (gl.length) await post(t, v.date, "stock", id, `${label} №${id}${v.note ? `: ${v.note}` : ""}`, gl);
  return id;
}

/**
 * Автоматично изписване от склада по редовете на издадена фактура (артикул на реда).
 * Предишното автоматично изписване по същата фактура се връща, за да е вярна наличността при редакция.
 * Хвърля StockError, ако няма наличност или има по-нови движения.
 */
export async function syncInvoiceStock(t: Tx, invoiceId: number, date: string, warehouseId: number | null) {
  const old = (await t.query<{ id: number }>("select id from stock_moves where invoice_id=$1 and source='auto' order by id desc", [invoiceId])).rows;
  for (const m of old) await deleteMove(t, m.id);
  if (!warehouseId) return null;
  const lines = (await t.query<{ item_id: number; qty: string }>("select item_id, sum(qty)::text qty from invoice_lines where invoice_id=$1 and item_id is not null group by item_id", [invoiceId])).rows;
  if (!lines.length) return null;
  return createMove(t, { date, type: "sale", warehouseId, invoiceId, source: "auto", note: "по фактура", lines: lines.map((l) => ({ itemId: l.item_id, qty: Number(l.qty) })) });
}

/** Изтрива движение, ако след него няма по-нови движения на същите артикули. */
export async function deleteMove(t: Tx, id: number) {
  const later = (await t.query("select 1 from stock_move_lines l where l.move_id<>$1 and l.move_id>$1 and l.item_id in (select item_id from stock_move_lines where move_id=$1) limit 1", [id])).rows.length;
  if (later) throw new StockError("След това движение има по-нови за същите артикули. Изтрийте първо тях, за да се запазят средните цени.");
  await unpost(t, "stock", id);
  await t.query("delete from stock_moves where id=$1", [id]);
}
