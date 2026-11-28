import { db } from "@/lib/db";
import { listCostCenters } from "@/lib/costcenters";
import { input } from "@/lib/styles";

/** Избор на обект/проект във форма. Не се показва, ако фирмата няма обекти. */
export default async function CostCenterSelect({ value, invoiceId, entryId }: { value?: number | null; invoiceId?: number; entryId?: number }) {
  const pg = await db();
  const list = await listCostCenters(pg);
  if (!list.length) return null;
  let v = value ?? null;
  if (v === null && invoiceId) v = (await pg.query<{ c: number | null }>("select cost_center_id c from invoices where id=$1", [invoiceId])).rows[0]?.c ?? null;
  if (v === null && entryId) v = (await pg.query<{ c: number | null }>("select cost_center_id c from journal where id=$1", [entryId])).rows[0]?.c ?? null;
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium">Обект / проект</label>
      <select name="cost_center_id" defaultValue={v ?? ""} className={input}>
        <option value="">Без обект</option>
        {list.filter((c) => c.active || c.id === v).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
      </select>
    </div>
  );
}
