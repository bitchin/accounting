"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, createPayment, db, post, unpost } from "./db";
import { ensureMore, listGarnish, listTrips, splitGarnish, tripCost } from "./payroll-more";
import { ensurePayrollExt } from "./payroll-ext";
import { payrollMonth } from "./queries";
import { checkIban } from "./validate";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => { const n = parseFloat(str(v).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

// ---------- Запори ----------
export async function saveGarnish(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const id = Number(fd.get("id")) || 0, url = "/payroll/garnishments";
  const emp = Number(fd.get("employee_id")), kind = str(fd.get("kind")) === "alimony" ? "alimony" : "general";
  const creditor = str(fd.get("creditor")), received = str(fd.get("received"));
  const total = cents(fd.get("total")), monthly = cents(fd.get("monthly"));
  const iban = str(fd.get("iban")).replace(/\s/g, "").toUpperCase() || null;
  if (!emp || !creditor || !received) back(url, "Попълнете служителя, взискателя и датата на запорното съобщение.");
  if (kind === "general" && !(total > 0)) back(url, "Въведете общата сума по запора.");
  if (kind === "alimony" && !(monthly > 0)) back(url, "Въведете месечната издръжка по решението.");
  if (iban) { const e = checkIban(iban); if (e) back(url, e); }
  const v = [emp, kind, creditor, str(fd.get("enforcer")), str(fd.get("case_no")), iban, total, monthly, fd.get("children") === "on", received, str(fd.get("note")) || null];
  if (id) await pg.query("update garnishments set employee_id=$2, kind=$3, creditor=$4, enforcer=$5, case_no=$6, iban=$7, total=$8, monthly=$9, children=$10, received=$11, note=$12 where id=$1", [id, ...v]);
  else await pg.query("insert into garnishments (employee_id, kind, creditor, enforcer, case_no, iban, total, monthly, children, received, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", v);
  await audit(pg, id ? "update" : "create", "garnishment", id || emp, { creditor, total, monthly });
  done(`${url}?saved=1`);
}

export async function toggleGarnish(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  await pg.query("update garnishments set active = not active where id=$1", [Number(fd.get("id"))]);
  done("/payroll/garnishments?saved=1");
}

export async function deleteGarnish(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const id = Number(fd.get("id"));
  if ((await pg.query("select 1 from pay_items where garnish_id=$1", [id])).rows.length) back("/payroll/garnishments", "По запора вече има удръжки. Спрете го вместо да го триете.");
  await pg.query("delete from garnishments where id=$1", [id]);
  done("/payroll/garnishments?saved=1");
}

/** Изчислява удръжките по запори за месеца (заменя изчислените по-рано, ако месецът не е одобрен). */
export async function computeGarnish(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  await ensurePayrollExt(pg);
  const y = Number(fd.get("year")), m = Number(fd.get("month")), url = `/payroll/garnishments?p=${y}-${String(m).padStart(2, "0")}`;
  if ((await pg.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m])).rows.length) back(url, "Заплатите за месеца са одобрени. Първо отменете одобрението.");
  await pg.query("delete from pay_items where year=$1 and month=$2 and garnish_id is not null", [y, m]);
  const all = await listGarnish(pg);
  const { lines, rates } = await payrollMonth(y, m);
  let n = 0;
  for (const l of lines) {
    const list = all.filter((g) => g.employee_id === l.id);
    if (!list.length) continue;
    for (const s of splitGarnish(l.net, rates.minWage, list)) {
      const g = list.find((x) => x.id === s.id)!;
      await pg.query("insert into pay_items (employee_id, year, month, kind, amount, note, garnish_id) values ($1,$2,$3,'deduction',$4,$5,$6)",
        [l.id, y, m, s.amount, `Запор: ${g.kind === "alimony" ? "издръжка, " : ""}${g.creditor}${g.case_no ? `, изп. дело ${g.case_no}` : ""}`, g.id]);
      n++;
    }
  }
  done(`${url}&computed=${n}`);
}

// ---------- Командировки ----------
export async function saveTrip(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const id = Number(fd.get("id")) || 0;
  const url = id ? `/payroll/trips/${id}` : "/payroll/trips";
  const emp = Number(fd.get("employee_id")), from = str(fd.get("date_from")), to = str(fd.get("date_to")) || from;
  if (!emp || !str(fd.get("destination")) || !from) back(url, "Попълнете служителя, мястото и датите.");
  if (to < from) back(url, "Крайната дата е преди началната.");
  if (id) {
    const t = (await listTrips(pg, id))[0];
    if (t?.report_date) back(url, "Командировката е отчетена. Първо отменете отчета.");
  }
  const calDays = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const days = parseFloat(str(fd.get("days")).replace(",", ".")) || calDays;
  const v = [emp, str(fd.get("order_no")), str(fd.get("destination")), fd.get("abroad") === "on", str(fd.get("purpose")), from, to, days,
    cents(fd.get("daily_rate")), cents(fd.get("lodging")), cents(fd.get("travel")), cents(fd.get("other")), cents(fd.get("advance")), str(fd.get("money_account")) === "503" ? "503" : "501"];
  let tid = id;
  if (id) await pg.query("update trips set employee_id=$2, order_no=$3, destination=$4, abroad=$5, purpose=$6, date_from=$7, date_to=$8, days=$9, daily_rate=$10, lodging=$11, travel=$12, other=$13, advance=$14, money_account=$15 where id=$1", [id, ...v]);
  else tid = (await pg.query<{ id: number }>("insert into trips (employee_id, order_no, destination, abroad, purpose, date_from, date_to, days, daily_rate, lodging, travel, other, advance, money_account) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id", v)).rows[0].id;
  if (!str(fd.get("order_no"))) await pg.query("update trips set order_no=$2 where id=$1", [tid, String(tid)]);
  await audit(pg, id ? "update" : "create", "trip", tid, { destination: v[2] });
  done(`/payroll/trips/${tid}?saved=1`);
}

/** Аванс за командировката: Дт 425 / Кт 501 (или 503). */
export async function payTripAdvance(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const t = (await listTrips(pg, Number(fd.get("id"))))[0];
  if (!t) redirect("/payroll/trips");
  const url = `/payroll/trips/${t.id}`;
  if (!(t.advance > 0) || t.advance_payment_id) back(url, "Няма аванс за изплащане или вече е изплатен.");
  await pg.transaction(async (x) => {
    const pid = await createPayment(x, { date: str(fd.get("date")) || t.date_from, direction: "out", amount: t.advance, description: `Аванс за командировка № ${t.order_no}, ${t.name}`, counterAccount: "425", moneyAccount: t.money_account });
    await x.query("update trips set advance_payment_id=$2 where id=$1", [t.id, pid]);
  });
  done(`${url}?saved=1`);
}

/**
 * Отчет на командировката (авансов отчет): дневни Дт 609, квартирни, пътни и други Дт 602 / Кт 425.
 * Разликата с аванса се урежда веднага: доплащане на служителя или връщане от него.
 */
export async function reportTrip(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const t = (await listTrips(pg, Number(fd.get("id"))))[0];
  if (!t) redirect("/payroll/trips");
  const url = `/payroll/trips/${t.id}`;
  if (t.report_date) back(url, "Командировката вече е отчетена.");
  if (t.advance > 0 && !t.advance_payment_id) back(url, "Първо запишете изплатения аванс (или махнете аванса).");
  const date = str(fd.get("date")) || t.date_to;
  const c = tripCost(t);
  await pg.transaction(async (x) => {
    await post(x, date, "trip", t.id, `Командировка № ${t.order_no}, ${t.name}, ${t.destination}`, [["609", c.perDiem, 0], ["602", t.lodging + t.travel + t.other, 0], ["425", 0, c.total]]);
    const diff = c.total - t.advance;
    let pid: number | null = null;
    if (diff !== 0) pid = await createPayment(x, { date, direction: diff > 0 ? "out" : "in", amount: Math.abs(diff), description: diff > 0 ? `Доплащане по командировка № ${t.order_no}, ${t.name}` : `Върнат остатък от аванс, командировка № ${t.order_no}, ${t.name}`, counterAccount: "425", moneyAccount: t.money_account });
    await x.query("update trips set report_date=$2, settle_payment_id=$3 where id=$1", [t.id, date, pid]);
  });
  done(`${url}?saved=1`);
}

async function dropPayment(x: Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0], id: number | null) {
  if (!id) return;
  await unpost(x, "payment", id);
  await x.query("delete from payments where id=$1", [id]);
}

export async function unreportTrip(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const t = (await listTrips(pg, Number(fd.get("id"))))[0];
  if (!t) redirect("/payroll/trips");
  await pg.transaction(async (x) => {
    await unpost(x, "trip", t.id);
    await dropPayment(x, t.settle_payment_id);
    await x.query("update trips set report_date=null, settle_payment_id=null where id=$1", [t.id]);
  });
  done(`/payroll/trips/${t.id}?saved=1`);
}

export async function deleteTrip(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureMore(pg);
  const t = (await listTrips(pg, Number(fd.get("id"))))[0];
  if (!t) redirect("/payroll/trips");
  if (t.report_date) back(`/payroll/trips/${t.id}`, "Първо отменете отчета на командировката.");
  await pg.transaction(async (x) => {
    await dropPayment(x, t.advance_payment_id);
    await x.query("delete from trips where id=$1", [t.id]);
  });
  done("/payroll/trips?deleted=1");
}
