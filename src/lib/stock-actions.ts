"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "./db";
import { createMove, deleteMove as coreDelete, ITEM_TYPES, MOVE_TYPES, StockError, type MoveIn, type MoveType } from "./stock-core";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const num = (v: FormDataEntryValue | null) => parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", "."));
const cents = (v: FormDataEntryValue | null) => Math.round(num(v) * 100) || 0;
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const errText = (e: unknown) => e instanceof StockError ? e.message : e instanceof Error && /не е балансиран|заключен|приключен|locked/i.test(e.message) ? e.message : null;

export async function saveItem(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")) || 0;
  const url = id ? `/stock/items/${id}` : "/stock/items/new";
  const v = { code: str(fd.get("code")), name: str(fd.get("name")), unit: str(fd.get("unit")) || "бр.", type: str(fd.get("type")), price: cents(fd.get("price")),
    vat: Number(fd.get("vat_rate") ?? 20), min: num(fd.get("min_qty")) || 0, barcode: str(fd.get("barcode")).replace(/\s/g, "") || null };
  if (!v.name) back(url, "Въведете наименование.");
  if (!(v.type in ITEM_TYPES)) back(url, "Изберете вид: стока, материал или продукция.");
  if (![0, 9, 20].includes(v.vat)) back(url, "Ставката на ДДС трябва да е 0, 9 или 20%.");
  if (v.min < 0) back(url, "Минималното количество не може да е отрицателно.");
  if (v.barcode && (await pg.query("select 1 from stock_items where barcode=$1 and id<>$2", [v.barcode, id])).rows.length) back(url, "Друг артикул вече има този баркод.");
  if (id) {
    const used = (await pg.query("select 1 from stock_move_lines where item_id=$1 limit 1", [id])).rows.length > 0;
    const old = (await pg.query<{ type: string }>("select type from stock_items where id=$1", [id])).rows[0];
    if (!old) redirect("/stock");
    if (used && old.type !== v.type) back(url, "Артикулът вече има движения и видът му (сметката) не може да се смени.");
    await pg.query("update stock_items set code=$2, name=$3, unit=$4, type=$5, price=$6, vat_rate=$7, min_qty=$8, barcode=$9 where id=$1", [id, v.code, v.name, v.unit, v.type, v.price, v.vat, v.min, v.barcode]);
    done(`/stock/items/${id}?saved=1`);
  }
  const code = v.code || String(Number((await pg.query<{ n: number }>("select count(*)::int n from stock_items")).rows[0].n) + 1).padStart(4, "0");
  const nid = (await pg.query<{ id: number }>("insert into stock_items (code, name, unit, type, price, vat_rate, min_qty, barcode) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id", [code, v.name, v.unit, v.type, v.price, v.vat, v.min, v.barcode])).rows[0].id;
  done(`/stock/items/${nid}?saved=1`);
}

export async function deleteItem(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  if ((await pg.query("select 1 from stock_move_lines where item_id=$1 limit 1", [id])).rows.length)
    back(`/stock/items/${id}`, "Артикулът има движения и не може да се изтрие. Първо изтрийте движенията му.");
  await pg.query("delete from stock_items where id=$1", [id]);
  done("/stock?deleted=1");
}

export async function saveWarehouse(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")) || 0, name = str(fd.get("name"));
  if (!name) back("/stock", "Въведете име на склада.");
  if (id) await pg.query("update warehouses set name=$2 where id=$1", [id, name]);
  else await pg.query("insert into warehouses (name) values ($1)", [name]);
  done("/stock?saved=1");
}

export async function deleteWarehouse(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  if ((await pg.query("select 1 from stock_moves where warehouse_id=$1 or to_warehouse_id=$1 limit 1", [id])).rows.length) back("/stock", "В склада има движения и не може да се изтрие.");
  if (Number((await pg.query<{ n: number }>("select count(*)::int n from warehouses")).rows[0].n) <= 1) back("/stock", "Трябва да остане поне един склад.");
  await pg.query("delete from warehouses where id=$1", [id]);
  done("/stock?deleted=1");
}

/** Записва движение от формата /stock/move. Редовете идват като item[], qty[], cost[]. */
export async function saveMove(fd: FormData) {
  await requireRole("accountant");
  const type = str(fd.get("type")) as MoveType;
  const url = `/stock/move?type=${type}${fd.get("invoice_id") ? `&invoice=${fd.get("invoice_id")}` : ""}`;
  if (!(type in MOVE_TYPES) || type === "inventory") back("/stock/move", "Изберете вид движение.");
  const items = fd.getAll("item").map(Number), qtys = fd.getAll("qty").map(num), costs = fd.getAll("cost").map(cents);
  const lines = items.map((itemId, i) => ({ itemId, qty: qtys[i], unitCost: costs[i] })).filter((l) => l.itemId);
  for (const l of lines) if (!(l.qty > 0)) back(url, "Количествата трябва да са положителни числа.");
  const date = str(fd.get("date"));
  if (!date) back(url, "Въведете дата.");
  const src = str(fd.get("source"));
  const v: MoveIn = { date, type, warehouseId: Number(fd.get("warehouse_id")), toWarehouseId: Number(fd.get("to_warehouse_id")) || null,
    invoiceId: (type === "receipt" && src === "invoice") || type === "sale" ? Number(fd.get("invoice_id")) || null : null,
    source: src === "invoice" || src === "401" ? src : "498", note: str(fd.get("note")), lines,
    output: type === "production" ? { itemId: Number(fd.get("out_item")), qty: num(fd.get("out_qty")) } : undefined };
  if (type === "receipt" && src === "invoice" && !v.invoiceId) back(url, "Изберете фактурата за покупка.");
  let id = 0;
  try { id = await (await db()).transaction((t) => createMove(t, v)); }
  catch (e) { const m = errText(e); if (m) back(url, m); throw e; }
  done(`/stock/movements/${id}?new=1`);
}

/** Инвентаризация: преброените количества се сравняват с наличността и разликите се осчетоводяват. */
export async function postInventory(fd: FormData) {
  await requireRole("accountant");
  const wh = Number(fd.get("warehouse_id")), date = str(fd.get("date"));
  const url = `/stock/inventory?warehouse=${wh}`;
  const costs = fd.getAll("inventory_cost");
  const lines = fd.getAll("item").map(Number).map((itemId, i) => ({ itemId, qty: 0, counted: str(fd.getAll("counted")[i]) === "" ? undefined : num(fd.getAll("counted")[i]), unitCost: cents(costs[i]) }))
    .filter((l) => l.counted !== undefined && !Number.isNaN(l.counted));
  if (!lines.length) back(url, "Попълнете преброените количества поне за един артикул.");
  let id = 0;
  try {
    id = await (await db()).transaction(async (t) => {
      const mid = await createMove(t, { date, type: "inventory", warehouseId: wh, note: str(fd.get("note")) || "Инвентаризация", lines });
      if (!(await t.query("select 1 from stock_move_lines where move_id=$1", [mid])).rows.length) throw new StockError("Няма разлики между преброеното и наличността. Нищо не е записано.");
      return mid;
    });
  } catch (e) { const m = errText(e); if (m) back(url, m); throw e; }
  done(`/stock/movements/${id}?new=1`);
}

export async function deleteMove(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  try { await (await db()).transaction((t) => coreDelete(t, id)); }
  catch (e) { const m = errText(e); if (m) back(`/stock/movements/${id}`, m); throw e; }
  done("/stock/movements?deleted=1");
}
