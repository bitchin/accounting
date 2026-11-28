"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, disposeAsset, unpost } from "./db";
import { ensureAssets } from "./assets";
import { disposalBlocker } from "./asset-actions";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const STATUSES = ["found", "missing", "damaged", "scrap"] as const;
const WRITE_OFF_REASON = { missing: "липса при инвентаризация", scrap: "бракуване при инвентаризация" } as const;

export async function createCount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAssets(pg);
  const date = str(fd.get("date"));
  if (!date) back("/assets/stocktake", "Въведете дата на инвентаризацията.");
  const id = await pg.transaction(async (t) => {
    const cid = (await t.query<{ id: number }>("insert into asset_counts (date, commission) values ($1,$2) returning id", [date, str(fd.get("commission"))])).rows[0].id;
    await t.query("insert into asset_count_lines (count_id, asset_id) select $1, id from assets where acquired_on <= $2 and (disposed_on is null or disposed_on > $2)", [cid, date]);
    return cid;
  });
  done(`/assets/stocktake/${id}`);
}

async function getCount(id: number) {
  const pg = await db();
  await ensureAssets(pg);
  return (await pg.query<{ id: number; date: string; posted_at: string | null }>("select id, date::text, posted_at::text from asset_counts where id=$1", [id])).rows[0];
}

export async function saveCount(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const c = await getCount(id);
  if (!c) redirect("/assets/stocktake");
  if (c.posted_at) back(`/assets/stocktake/${id}`, "Инвентаризацията е приключена. Първо отменете отписването.");
  const pg = await db();
  const { rows } = await pg.query<{ asset_id: number }>("select asset_id from asset_count_lines where count_id=$1", [id]);
  await pg.transaction(async (t) => {
    await t.query("update asset_counts set commission=$2, note=$3 where id=$1", [id, str(fd.get("commission")), str(fd.get("note"))]);
    for (const r of rows) {
      const st = str(fd.get(`s_${r.asset_id}`)) as (typeof STATUSES)[number];
      await t.query("update asset_count_lines set status=$3, note=$4 where count_id=$1 and asset_id=$2", [id, r.asset_id, STATUSES.includes(st) ? st : "found", str(fd.get(`n_${r.asset_id}`))]);
    }
  });
  done(`/assets/stocktake/${id}?saved=1`);
}

/** Отписва липсващите и бракуваните: Дт 241, Дт 609 / Кт 20x за всеки. */
export async function postCount(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const c = await getCount(id);
  if (!c) redirect("/assets/stocktake");
  if (c.posted_at) redirect(`/assets/stocktake/${id}`);
  const pg = await db();
  const { rows } = await pg.query<{ asset_id: number; status: "missing" | "scrap"; name: string }>(
    "select l.asset_id, l.status, a.name from asset_count_lines l join assets a on a.id=l.asset_id where l.count_id=$1 and l.status in ('missing','scrap') and a.disposed_on is null", [id]);
  for (const r of rows) { const e = await disposalBlocker(r.asset_id, c.date); if (e) back(`/assets/stocktake/${id}`, `${r.name}: ${e}`); }
  await pg.transaction(async (t) => {
    for (const r of rows) await disposeAsset(t, r.asset_id, c.date, WRITE_OFF_REASON[r.status]);
    await t.query("update asset_counts set posted_at=now() where id=$1", [id]);
  });
  done(`/assets/stocktake/${id}?posted=${rows.length}`);
}

export async function unpostCount(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const c = await getCount(id);
  if (!c?.posted_at) redirect(`/assets/stocktake/${id}`);
  const pg = await db();
  const { rows } = await pg.query<{ asset_id: number }>(
    "select l.asset_id from asset_count_lines l join assets a on a.id=l.asset_id where l.count_id=$1 and l.status in ('missing','scrap') and a.disposed_on=$2 and a.dispose_reason like '%инвентаризация'", [id, c.date]);
  await pg.transaction(async (t) => {
    for (const r of rows) {
      await unpost(t, "asset_out", r.asset_id);
      await t.query("update assets set disposed_on=null, dispose_reason=null where id=$1", [r.asset_id]);
    }
    await t.query("update asset_counts set posted_at=null where id=$1", [id]);
  });
  done(`/assets/stocktake/${id}`);
}

export async function deleteCount(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const c = await getCount(id);
  if (c?.posted_at) back(`/assets/stocktake/${id}`, "Първо отменете отписването.");
  const pg = await db();
  await pg.query("delete from asset_counts where id=$1", [id]);
  done("/assets/stocktake");
}
