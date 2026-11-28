"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, createAsset, createInvoice, disposeAsset, nextDocNumber, post, runDepreciation, unpost } from "./db";
import { assetCat, dateMi, ensureAssets, startMi } from "./assets";
import { EXPENSE_CATS } from "./accounts";
import { NOW } from "./queries";

const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };

export async function saveAsset(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const name = str(fd.get("name")), category = str(fd.get("category")), date = str(fd.get("date"));
  const cost = cents(fd.get("cost")), years = Number(fd.get("years")) || 0;
  if (!name) back("/assets/new", "Въведете име на актива.");
  if (!(cost > 0)) back("/assets/new", "Стойността трябва да е положителна.");
  if (years < 1 || years > 100) back("/assets/new", "Полезният живот трябва да е между 1 и 100 години.");
  if (!date) back("/assets/new", "Въведете дата на придобиване.");
  const id = await pg.transaction((t) => createAsset(t, { name, category, acquiredOn: date, cost, years, inventoryNo: str(fd.get("inventory_no")), invoiceId: Number(fd.get("invoice_id")) || null }));
  done(`/assets/${id}?new=1`);
}

export async function updateAsset(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const url = `/assets/${id}`;
  const a = (await pg.query<{ name: string; category: string; acquired_on: string; cost: number; source_account: string }>("select name, category, acquired_on::text, cost, source_account from assets where id=$1", [id])).rows[0];
  if (!a) redirect("/assets");
  const started = (await pg.query("select 1 from depr_lines where asset_id=$1", [id])).rows.length > 0;
  const name = str(fd.get("name")) || a.name, years = Number(fd.get("years")) || 0;
  if (years < 1 || years > 100) back(url, "Полезният живот трябва да е между 1 и 100 години.");
  const category = str(fd.get("category")) || a.category, date = str(fd.get("date")) || a.acquired_on, cost = cents(fd.get("cost")) || a.cost;
  if (started && (category !== a.category || date !== a.acquired_on || cost !== a.cost))
    back(url, "Вече има начислена амортизация. Вид, дата и стойност не може да се променят. Първо отменете амортизацията за месеците след придобиването.");
  await pg.transaction(async (t) => {
    const acc = assetCat(category).account;
    await t.query("update assets set name=$2, category=$3, account=$4, acquired_on=$5, cost=$6, years=$7, inventory_no=$8 where id=$1", [id, name, category, acc, date, cost, years, str(fd.get("inventory_no"))]);
    await ensureAssets(t);
    await t.query("update assets set location=$2, responsible=$3 where id=$1", [id, str(fd.get("location")) || null, str(fd.get("responsible")) || null]);
    if (!started) {
      await unpost(t, "asset", id);
      if (a.source_account !== acc) {
        await post(t, date, "asset", id, `Заведен актив: ${name}`, [[acc, cost, 0], [a.source_account, 0, cost]]);
      }
    }
  });
  done(`${url}?saved=1`);
}

export async function deleteAsset(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  if ((await pg.query("select 1 from depr_lines where asset_id=$1", [id])).rows.length)
    back(`/assets/${id}`, "За актива има начислена амортизация и не може да се изтрие. Ако вече не го използвате, отпишете го.");
  await pg.transaction(async (t) => {
    await unpost(t, "asset", id);
    await t.query("delete from assets where id=$1", [id]);
  });
  done("/assets?deleted=1");
}

export async function disposeAssetAction(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), date = str(fd.get("date")) || NOW.date;
  const a = (await pg.query<{ acquired_on: string; disposed_on: string | null }>("select acquired_on::text, disposed_on::text from assets where id=$1", [id])).rows[0];
  if (!a || a.disposed_on) redirect(`/assets/${id}`);
  if (date < a.acquired_on) back(`/assets/${id}`, "Датата на отписване е преди придобиването.");
  const err = await disposalBlocker(id, date);
  if (err) back(`/assets/${id}`, err);
  await ensureAssets(pg);
  await pg.transaction((t) => disposeAsset(t, id, date, str(fd.get("reason")) || "бракуване"));
  done(`/assets/${id}?disposed=1`);
}

export async function undisposeAsset(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  await pg.transaction(async (t) => {
    await unpost(t, "asset_out", id);
    await ensureAssets(t);
    await t.query("update assets set disposed_on=null, sale_invoice_id=null, dispose_reason=null where id=$1", [id]);
  });
  done(`/assets/${id}`);
}

export async function runDepreciationAction(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  if (y * 12 + m - 1 > NOW.year * 12 + NOW.month - 1) back("/assets", "Не може да се начислява амортизация за бъдещ месец.");
  const last = (await pg.query<{ k: number | null }>("select max(year*12+month-1) k from depr_runs")).rows[0].k;
  if (last != null && y * 12 + m - 1 !== last + 1) back("/assets", "Амортизацията се начислява месец по месец, по ред.");
  await pg.transaction((t) => runDepreciation(t, y, m));
  done(`/assets?run=${y}-${String(m).padStart(2, "0")}`);
}

export async function undoDepreciation(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const last = (await pg.query<{ y: number; m: number }>("select year y, month m from depr_runs order by year desc, month desc limit 1")).rows[0];
  if (!last || last.y !== y || last.m !== m) back("/assets", "Може да се отмени само последният начислен месец.");
  const dispAfter = (await pg.query("select 1 from assets a join depr_lines d on d.asset_id=a.id where a.disposed_on is not null and d.year=$1 and d.month=$2", [y, m])).rows.length;
  if (dispAfter) back("/assets", "Има отписан актив с амортизация за този месец. Първо отменете отписването.");
  await pg.transaction(async (t) => {
    await unpost(t, "depr", y * 100 + m);
    await t.query("delete from depr_lines where year=$1 and month=$2", [y, m]);
    await t.query("delete from depr_runs where year=$1 and month=$2", [y, m]);
  });
  done("/assets?undone=1");
}

const MN = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];

/**
 * Може ли активът да се отпише на тази дата. Амортизацията трябва да е начислена точно до месеца преди отписването:
 * ако е изостанала, по-късното начисляване би добавило амортизация за вече отписан актив.
 */
export async function disposalBlocker(id: number, date: string): Promise<string | null> {
  const pg = await db();
  const a = (await pg.query<{ acquired_on: string; disposed_on: string | null }>("select acquired_on::text, disposed_on::text from assets where id=$1", [id])).rows[0];
  if (!a) return "Няма такъв актив.";
  if (a.disposed_on) return "Активът вече е отписан.";
  if (date < a.acquired_on) return "Датата на отписване е преди придобиването.";
  const k = dateMi(date);
  const lastRun = (await pg.query<{ k: number | null }>("select max(year*12+month-1) k from depr_runs")).rows[0].k;
  if (lastRun != null && lastRun >= k) return "Вече има начислена амортизация за месеца на отписването или след него. Първо я отменете.";
  const need = k - 1;
  if (startMi({ id, category: "", acquired_on: a.acquired_on, cost: 0, years: 1, disposed_on: null }) <= need && (lastRun == null || lastRun < need)) {
    const [y, m] = [Math.floor(need / 12), (need % 12) + 1];
    return `Първо начислете амортизацията до ${MN[m - 1]} ${y} включително (от „Дълготрайни активи“), за да е точна остатъчната стойност.`;
  }
  return null;
}

/** Сметката, от която идва сумата: разходната сметка на фактурата за покупка или 498. */
async function sourceAccount(invoiceId: number | null) {
  if (!invoiceId) return "498";
  const pg = await db();
  const inv = (await pg.query<{ category: string }>("select category from invoices where id=$1 and kind='in'", [invoiceId])).rows[0];
  return inv ? EXPENSE_CATS.find((c) => c.key === inv.category)?.account ?? "609" : "498";
}

/** Подобрение може да се променя само ако още няма начислена амортизация от месеца, в който действа. */
async function improvementLocked(date: string) {
  const pg = await db();
  const lastRun = (await pg.query<{ k: number | null }>("select max(year*12+month-1) k from depr_runs")).rows[0].k;
  return lastRun != null && lastRun >= dateMi(date) + 1;
}

export async function saveImprovement(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAssets(pg);
  const assetId = Number(fd.get("asset_id")), impId = Number(fd.get("id")) || 0;
  const url = `/assets/${assetId}`;
  const date = str(fd.get("date")), amount = cents(fd.get("amount")), description = str(fd.get("description")) || "Подобрение";
  const invoiceId = Number(fd.get("invoice_id")) || null;
  const a = (await pg.query<{ name: string; account: string; acquired_on: string; disposed_on: string | null }>("select name, account, acquired_on::text, disposed_on::text from assets where id=$1", [assetId])).rows[0];
  if (!a) redirect("/assets");
  if (a.disposed_on) back(url, "Активът е отписан.");
  if (!date || date < a.acquired_on) back(url, "Датата на подобрението трябва да е след придобиването на актива.");
  if (!(amount > 0)) back(url, "Сумата трябва да е положителна.");
  if (await improvementLocked(date)) back(url, "За месеца след тази дата вече е начислена амортизация. Изберете по-късна дата или първо отменете амортизацията.");
  if (impId) {
    const old = (await pg.query<{ date: string }>("select date::text from asset_improvements where id=$1 and asset_id=$2", [impId, assetId])).rows[0];
    if (!old) back(url, "Няма такова подобрение.");
    if (await improvementLocked(old.date)) back(url, "Подобрението вече участва в начислена амортизация и не може да се променя.");
  }
  const source = await sourceAccount(invoiceId);
  await pg.transaction(async (t) => {
    let id = impId;
    if (id) {
      await unpost(t, "asset_imp", id);
      await t.query("update asset_improvements set date=$2, amount=$3, description=$4, invoice_id=$5, source_account=$6 where id=$1", [id, date, amount, description, invoiceId, source]);
    } else {
      id = (await t.query<{ id: number }>("insert into asset_improvements (asset_id, date, amount, description, invoice_id, source_account) values ($1,$2,$3,$4,$5,$6) returning id", [assetId, date, amount, description, invoiceId, source])).rows[0].id;
    }
    if (source !== a.account) await post(t, date, "asset_imp", id, `Подобрение на ${a.name}: ${description}`, [[a.account, amount, 0], [source, 0, amount]]);
  });
  done(`${url}?saved=1`);
}

export async function deleteImprovement(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAssets(pg);
  const id = Number(fd.get("id")), assetId = Number(fd.get("asset_id"));
  const r = (await pg.query<{ date: string }>("select date::text from asset_improvements where id=$1", [id])).rows[0];
  if (!r) redirect(`/assets/${assetId}`);
  if (await improvementLocked(r.date)) back(`/assets/${assetId}`, "Подобрението вече участва в начислена амортизация. Първо отменете амортизацията за месеците след него.");
  await pg.transaction(async (t) => {
    await unpost(t, "asset_imp", id);
    await t.query("delete from asset_improvements where id=$1", [id]);
  });
  done(`/assets/${assetId}?saved=1`);
}

/** Продажба: издава фактура (приход в 709) и отписва актива (Дт 241, Дт 609 / Кт 20x). */
export async function sellAsset(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureAssets(pg);
  const id = Number(fd.get("id"));
  const url = `/assets/${id}`;
  const date = str(fd.get("date")) || NOW.date, price = cents(fd.get("price"));
  if (!(price > 0)) back(url, "Въведете продажната цена без ДДС.");
  const err = await disposalBlocker(id, date);
  if (err) back(url, err);
  const a = (await pg.query<{ name: string; inventory_no: string | null }>("select name, inventory_no from assets where id=$1", [id])).rows[0];
  const reg = (await pg.query<{ vat_registered: boolean }>("select vat_registered from settings where id=1")).rows[0]?.vat_registered ?? true;
  let partyId = Number(fd.get("party_id")) || 0;
  const pname = str(fd.get("party_name"));
  if (!partyId && !pname) back(url, "Изберете купувач или въведете името му.");
  const rate = reg ? Number(fd.get("vat_rate") ?? 20) : 0;
  if (![0, 9, 20].includes(rate)) back(url, "Невалидна ставка на ДДС.");
  const due = new Date(new Date(date + "T00:00:00Z").getTime() + 7 * 864e5).toISOString().slice(0, 10);
  let invId = 0;
  try {
    await pg.transaction(async (t) => {
      if (!partyId) partyId = (await t.query<{ id: number }>("insert into parties (name, eik, country) values ($1,$2,'BG') returning id", [pname, str(fd.get("party_eik")) || null])).rows[0].id;
      const number = await nextDocNumber(t);
      invId = await createInvoice(t, {
        kind: "out", number, partyId, date, due, description: `Продажба на ${a.name}`, category: "other",
        lines: [{ description: `Продажба на дълготраен актив: ${a.name}${a.inventory_no ? `, инв. № ${a.inventory_no}` : ""}`, unit: "бр.", qty: 1, price, vat_rate: rate, vat_reason: reg ? (rate === 0 ? "exempt" : null) : "nonreg", category: "other" }],
      });
      await disposeAsset(t, id, date, "продажба");
      await t.query("update assets set sale_invoice_id=$2 where id=$1", [id, invId]);
    });
  } catch (e) { back(url, e instanceof Error ? e.message : String(e)); }
  done(`${url}?sold=${invId}`);
}
