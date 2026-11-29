import "server-only";
import { db } from "./db";
import { listWarehouses } from "./stock";

/** Артикули и складове за формата за фактура. */
export async function stockFormProps() {
  const pg = await db();
  const stockItems = (await pg.query<{ id: number; code: string; name: string; unit: string; price: number; vat_rate: number; barcode: string | null }>(
    "select id, code, name, unit, price, vat_rate, barcode from stock_items order by code, name")).rows;
  return { stockItems, warehouses: stockItems.length ? await listWarehouses() : [] };
}
