"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { db, post, unpost } from "./db";
import { fetchEcb, openFxInvoices, rateOn, toEur } from "./fx";
import { logError } from "./errlog";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const numv = (v: FormDataEntryValue | null) => parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) || 0;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Отворена от линк в съобщение (валута, дата, откъде е дошъл потребителят): след действието се остава там. */
const ctx = (fd: FormData) => {
  const q = new URLSearchParams();
  const ccy = str(fd.get("ctx_ccy")), date = str(fd.get("ctx_date")), back = str(fd.get("back"));
  if (/^[A-Z]{3}$/.test(ccy)) q.set("ccy", ccy);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) q.set("date", date);
  if (/^\/(?!\/)/.test(back)) q.set("back", back);
  return q.toString();
};
const fxUrl = (fd: FormData, extra = "") => { const q = [ctx(fd), extra].filter(Boolean).join("&"); return `/fx${q ? `?${q}` : ""}`; };

export async function fetchRatesAction(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  let n = 0;
  try { n = await fetchEcb(pg, str(fd.get("history")) === "1"); }
  catch (e) { logError("fx-fetch", e); back(fxUrl(fd), `Курсовете не можаха да се изтеглят (${msg(e)}). Въведете курса ръчно в полето „Въведи или поправи курс“ (курсът е на сайта на БНБ).`); }
  done(fxUrl(fd, `fetched=${n}`));
}

export async function saveRate(fd: FormData) {
  await requireRole("accountant");
  const date = str(fd.get("date")), ccy = str(fd.get("ccy")).toUpperCase(), rate = numv(fd.get("rate"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[A-Z]{3}$/.test(ccy) || ccy === "EUR" || !(rate > 0)) back(fxUrl(fd), "Попълнете дата, валута и курс (колко единици валута струва 1 евро).");
  const pg = await db();
  await pg.query("insert into fx_rates (date, ccy, rate, source) values ($1,$2,$3,'ръчно') on conflict (date, ccy) do update set rate=excluded.rate, source='ръчно'", [date, ccy, rate]);
  done(fxUrl(fd, "saved=1"));
}

export async function deleteRate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await pg.query("delete from fx_rates where date=$1 and ccy=$2", [str(fd.get("date")), str(fd.get("ccy"))]);
  done("/fx");
}

/**
 * Окончателно плащане на фактура във валута: разликата между балансовата стойност и платеното в евро е курсова разлика.
 * Вземане (411): недоплатено -> Дт 624 / Кт 411; надплатено -> Дт 411 / Кт 724. Задължение (401): обратно.
 * Записва се като служебно „плащане“ (без банка), за да се води фактурата за платена; изтрива се като всяко плащане.
 */
export async function settleFx(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("invoice_id")), date = str(fd.get("date"));
  const url = `/invoices/${id}`;
  const pg = await db();
  const inv = (await pg.query<{ kind: "out" | "in"; number: string; currency: string; total: number; paid: number; reval: number }>(`
    select kind, number, currency, (net+vat)::int total, coalesce((select sum(amount) from payments where invoice_id=i.id),0)::int paid,
      coalesce((select sum(diff) from fx_reval_lines where invoice_id=i.id),0)::int reval from invoices i where id=$1`, [id])).rows[0];
  if (!inv || inv.currency === "EUR") back(url, "Фактурата не е във валута.");
  if (!inv.paid) back(url, "Първо запишете плащането от банката.");
  const remaining = inv.total + inv.reval - inv.paid; // балансова стойност, която остава
  const statusFix = inv.total - inv.paid;              // колко липсва до „платена“
  if (!remaining && !statusFix) back(url, "Няма курсова разлика.");
  const acc = inv.kind === "out" ? "411" : "401";
  // знак на разликата за фирмата: при вземане остатъкът е загуба, при задължение е печалба
  const loss = inv.kind === "out" ? remaining > 0 : remaining < 0;
  const amt = Math.abs(remaining);
  const lines: [string, number, number][] = !amt ? [] : inv.kind === "out"
    ? (loss ? [["624", amt, 0], [acc, 0, amt]] : [[acc, amt, 0], ["724", 0, amt]])
    : (loss ? [["624", amt, 0], [acc, 0, amt]] : [[acc, amt, 0], ["724", 0, amt]]);
  try {
    await pg.transaction(async (t) => {
      const pid = (await t.query<{ id: number }>("insert into payments (date, direction, amount, description, invoice_id, counter_account, money_account) values ($1,$2,$3,$4,$5,$6,$7) returning id",
        [date, inv.kind === "out" ? "in" : "out", statusFix, `Курсова разлика по ф-ра ${inv.number}`, id, acc, loss ? "624" : "724"])).rows[0].id;
      if (lines.length) await post(t, date, "payment", pid, `Курсова разлика по ф-ра ${inv.number} (${inv.currency})`, lines);
    });
  } catch (e) { back(url, msg(e)); }
  done(`${url}?fx=1`);
}

/** Преоценка към дата на неплатените вземания и задължения във валута и на валутната сметка 504. */
export async function runReval(fd: FormData) {
  await requireRole("accountant");
  const date = str(fd.get("date"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/fx/revalue", "Изберете дата.");
  const pg = await db();
  if ((await pg.query("select 1 from fx_reval where date=$1", [date])).rows.length) back(`/fx/revalue?date=${date}`, "Към тази дата вече има преоценка. Изтрийте я, ако искате да я направите отново.");
  const list = await openFxInvoices(pg, date);
  const lines: { invoice_id: number | null; account: string; ccy: string; cur: number; rate: number; diff: number }[] = [];
  const missing = new Set<string>();
  for (const r of list) {
    const rt = await rateOn(pg, date, r.currency);
    if (!rt) { missing.add(r.currency); continue; }
    const diff = toEur(r.openCur, rt.rate) - r.book;
    if (diff) lines.push({ invoice_id: r.id, account: r.kind === "out" ? "411" : "401", ccy: r.currency, cur: r.openCur, rate: rt.rate, diff });
  }
  const ccy504 = str(fd.get("ccy504")).toUpperCase(), cur504 = Math.round(numv(fd.get("cur504")) * 100);
  if (ccy504 && cur504) {
    const rt = await rateOn(pg, date, ccy504);
    if (!rt) missing.add(ccy504);
    else {
      const book = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal j join journal_lines l on l.entry_id=j.id where l.account='504' and j.date <= $1", [date])).rows[0].s);
      const diff = toEur(cur504, rt.rate) - book;
      if (diff) lines.push({ invoice_id: null, account: "504", ccy: ccy504, cur: cur504, rate: rt.rate, diff });
    }
  }
  if (missing.size) back(`/fx/revalue?date=${date}`, `Липсва курс към ${date.split("-").reverse().join(".")} за ${[...missing].join(", ")}. Изтеглете или въведете курса.`);
  if (!lines.length) back(`/fx/revalue?date=${date}`, "Няма курсови разлики за осчетоводяване.");
  // увеличение на вземане/валута = печалба; увеличение на задължение = загуба
  const je: [string, number, number][] = [];
  for (const l of lines) {
    const gain = l.account === "401" ? l.diff < 0 : l.diff > 0, a = Math.abs(l.diff);
    if (l.diff > 0) je.push([l.account, a, 0]); else je.push([l.account, 0, a]);
    je.push(gain ? ["724", 0, a] : ["624", a, 0]);
  }
  let id = 0;
  try {
    await pg.transaction(async (t) => {
      id = (await t.query<{ id: number }>("insert into fx_reval (date, note) values ($1,$2) returning id", [date, `Преоценка на валутни позиции към ${date}`])).rows[0].id;
      for (const l of lines) await t.query("insert into fx_reval_lines (reval_id, invoice_id, account, ccy, cur_amount, rate, diff) values ($1,$2,$3,$4,$5,$6,$7)", [id, l.invoice_id, l.account, l.ccy, l.cur, l.rate, l.diff]);
      await post(t, date, "fxreval", id, `Преоценка на валутни позиции към ${date.split("-").reverse().join(".")}`, je);
    });
  } catch (e) { back(`/fx/revalue?date=${date}`, msg(e)); }
  done(`/fx/revalue?date=${date}&done=${id}`);
}

export async function deleteReval(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  if ((await pg.query("select 1 from fx_reval where date > (select date from fx_reval where id=$1)", [id])).rows.length) back("/fx/revalue", "Първо изтрийте по-новите преоценки.");
  if ((await pg.query("select 1 from fx_reval_lines l join payments p on p.invoice_id=l.invoice_id and p.money_account in ('624','724') where l.reval_id=$1", [id])).rows.length) back("/fx/revalue", "По някоя от фактурите вече е записана окончателна курсова разлика. Първо изтрийте нея (от плащанията по фактурата).");
  try { await pg.transaction(async (t) => { await unpost(t, "fxreval", id); await t.query("delete from fx_reval where id=$1", [id]); }); }
  catch (e) { back("/fx/revalue", msg(e)); }
  done("/fx/revalue");
}
