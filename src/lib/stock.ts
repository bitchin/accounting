import "server-only";
import { db } from "./db";
import type { ItemType, MoveType } from "./stock-core";

export type StockItem = { id: number; code: string; name: string; unit: string; type: ItemType; price: number; vat_rate: number; min_qty: number; qty: number; value: number; moves: number; barcode: string | null };
export type Warehouse = { id: number; name: string };

export async function listWarehouses(): Promise<Warehouse[]> {
  const pg = await db();
  return (await pg.query<Warehouse>("select id, name from warehouses order by id")).rows;
}

/** Артикули с наличност и стойност (общо или за един склад) към дата. */
export async function listItems(opts: { warehouseId?: number; date?: string } = {}): Promise<StockItem[]> {
  const pg = await db();
  return (await pg.query<StockItem>(`select i.id, i.code, i.name, i.unit, i.type, i.price, i.vat_rate, i.min_qty::float8 min_qty, i.barcode,
      coalesce(sum(l.qty) filter (where ok), 0)::float8 qty, coalesce(sum(l.amount) filter (where ok), 0)::int value, count(l.id)::int moves
    from stock_items i
    left join lateral (select l.*, ($1::int is null or l.warehouse_id=$1) and ($2::date is null or m.date <= $2) ok
      from stock_move_lines l join stock_moves m on m.id=l.move_id where l.item_id=i.id) l on true
    group by i.id order by i.code, i.name`, [opts.warehouseId ?? null, opts.date ?? null])).rows;
}

export async function getItem(id: number) {
  return (await listItems()).find((i) => i.id === id) ?? null;
}

/** Наличност по склад за всеки артикул (за формите и инвентаризацията). */
export async function stockByWarehouse() {
  const pg = await db();
  return (await pg.query<{ item_id: number; warehouse_id: number; qty: number; value: number }>(
    "select item_id, warehouse_id, sum(qty)::float8 qty, sum(amount)::int value from stock_move_lines group by item_id, warehouse_id")).rows;
}

export type MoveRow = { id: number; date: string; type: MoveType; warehouse: string; to_warehouse: string | null; invoice_id: number | null; invoice_number: string | null; note: string | null; source: string | null; lines: number; value: number; is_last: boolean };

export async function listMoves(f: { from?: string; to?: string; type?: string; itemId?: number; warehouseId?: number } = {}): Promise<MoveRow[]> {
  const pg = await db();
  return (await pg.query<MoveRow>(`select m.id, m.date::text, m.type, w.name warehouse, w2.name to_warehouse, m.invoice_id, inv.number invoice_number, m.note, m.source,
      (select count(*)::int from stock_move_lines where move_id=m.id) lines,
      (select coalesce(sum(abs(amount)),0)::int from stock_move_lines where move_id=m.id and (m.type<>'transfer' or qty>0)) as value,
      not exists (select 1 from stock_move_lines a join stock_move_lines b on b.item_id=a.item_id and b.move_id>a.move_id where a.move_id=m.id) is_last
    from stock_moves m join warehouses w on w.id=m.warehouse_id left join warehouses w2 on w2.id=m.to_warehouse_id left join invoices inv on inv.id=m.invoice_id
    where ($1::date is null or m.date >= $1) and ($2::date is null or m.date <= $2) and ($3::text is null or m.type=$3)
      and ($4::int is null or exists (select 1 from stock_move_lines where move_id=m.id and item_id=$4))
      and ($5::int is null or m.warehouse_id=$5 or m.to_warehouse_id=$5)
    order by m.date desc, m.id desc`, [f.from || null, f.to || null, f.type || null, f.itemId ?? null, f.warehouseId ?? null])).rows;
}

export async function getMove(id: number) {
  const pg = await db();
  const m = (await listMoves()).find((x) => x.id === id);
  if (!m) return null;
  const lines = (await pg.query<{ id: number; item_id: number; code: string; name: string; unit: string; type: ItemType; warehouse: string; qty: number; amount: number }>(
    `select l.id, l.item_id, i.code, i.name, i.unit, i.type, w.name warehouse, l.qty::float8 qty, l.amount from stock_move_lines l join stock_items i on i.id=l.item_id join warehouses w on w.id=l.warehouse_id where l.move_id=$1 order by l.id`, [id])).rows;
  return { ...m, lines };
}

/** Движение на артикулите за период: начално, вход, изход, крайно (количество и стойност). */
export async function turnover(from: string, to: string, warehouseId?: number) {
  const pg = await db();
  return (await pg.query<{ id: number; code: string; name: string; unit: string; type: ItemType; q0: number; v0: number; qin: number; vin: number; qout: number; vout: number; q1: number; v1: number }>(
    `select i.id, i.code, i.name, i.unit, i.type,
      coalesce(sum(l.qty) filter (where m.date < $1),0)::float8 q0, coalesce(sum(l.amount) filter (where m.date < $1),0)::int v0,
      coalesce(sum(l.qty) filter (where m.date between $1 and $2 and l.qty>0),0)::float8 qin, coalesce(sum(l.amount) filter (where m.date between $1 and $2 and l.qty>0),0)::int vin,
      coalesce(-sum(l.qty) filter (where m.date between $1 and $2 and l.qty<0),0)::float8 qout, coalesce(-sum(l.amount) filter (where m.date between $1 and $2 and l.qty<0),0)::int vout,
      coalesce(sum(l.qty) filter (where m.date <= $2),0)::float8 q1, coalesce(sum(l.amount) filter (where m.date <= $2),0)::int v1
    from stock_items i left join stock_move_lines l on l.item_id=i.id and ($3::int is null or l.warehouse_id=$3) left join stock_moves m on m.id=l.move_id
    group by i.id order by i.code`, [from, to, warehouseId ?? null])).rows;
}

/** Карта на артикул: всички движения с натрупана наличност. */
export async function itemCard(itemId: number, from: string, to: string, warehouseId?: number) {
  const pg = await db();
  return (await pg.query<{ move_id: number; date: string; type: MoveType; warehouse: string; qty: number; amount: number; bal_q: number; bal_v: number }>(
    `select * from (select m.id move_id, m.date::text date, m.type, w.name warehouse, l.qty::float8 qty, l.amount,
        sum(l.qty) over (order by m.date, m.id, l.id)::float8 bal_q, sum(l.amount) over (order by m.date, m.id, l.id)::int bal_v
      from stock_move_lines l join stock_moves m on m.id=l.move_id join warehouses w on w.id=l.warehouse_id
      where l.item_id=$1 and ($4::int is null or l.warehouse_id=$4)) x where date between $2 and $3 order by date, move_id`, [itemId, from, to, warehouseId ?? null])).rows;
}

/** Фактури за покупка, към които може да се върже доставка (без вече свързани). */
export async function purchaseInvoicesForStock() {
  const pg = await db();
  return (await pg.query<{ id: number; number: string; party: string; date: string; net: number; description: string; category: string }>(
    `select i.id, i.number, p.name party, i.date::text, i.net, i.description, i.category from invoices i join parties p on p.id=i.party_id
     where i.kind='in' and i.category <> 'asset' and not exists (select 1 from stock_moves where invoice_id=i.id) order by i.date desc limit 50`)).rows;
}

export async function salesInvoice(id: number) {
  const pg = await db();
  return (await pg.query<{ id: number; number: string; party: string; date: string; description: string; kind: string }>(
    "select i.id, i.number, p.name party, i.date::text, i.description, i.kind from invoices i join parties p on p.id=i.party_id where i.id=$1", [id])).rows[0] ?? null;
}
