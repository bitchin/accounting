"use server";
import { money } from "./format.ts";
import { invoiceBlockers } from "./invoice-blockers";
import { deleteSnapshot, ensurePayrollExt, rateOverrides } from "./payroll-ext";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ensureTimesheet } from "./timesheet";
import { ensureNapCodes } from "./nap-codes";
import { assertNotReversed, assertOpen, audit, db, postPayment, repostInvoice, unpost, vatLocked, writeInvoice } from "./db";
import { readInvoiceForm } from "./invoice-form";
import { dropInvoiceFiscalPayments, refreshFiscalFor } from "./fiscal-db";
import { setInvoiceCostCenter } from "./costcenters";
import { StockError, syncInvoiceStock } from "./stock-core";
import { calcLines, summarize, type DocType } from "./invoice-lines";
import { CASH_OTHER, PAY_OTHER } from "./accounts";
import { checkEgn, checkEik, checkIban, checkVatNo } from "./validate";
import { todayIso } from "./format";
import { ratesFor } from "./payroll";
import { findParty } from "./parties";
import { openVatMonth } from "./places";

const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const LOCKED = (date: string) => `Месецът е приключен по ДДС. ${openVatMonth(date).replace(/^п/, "П")}.`;

// ---------- Фактури ----------
export async function updateInvoice(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const url = `/invoices/${id}`;
  const { rows } = await pg.query<{ kind: "out" | "in"; date: string; number: string; doc_type: DocType; ref_invoice_id: number | null; protocol_no: string | null }>(
    "select kind, date::text, number, doc_type, ref_invoice_id, protocol_no from invoices where id=$1", [id]);
  const old = rows[0];
  if (!old) back("/invoices", "Фактурата не съществува.");
  const date = str(fd.get("date"));
  let err = "";
  try { await pg.transaction(async (t) => {
    if (await vatLocked(t, old.date) || await vatLocked(t, date)) { err = LOCKED(await vatLocked(t, old.date) ? old.date : date); return; }
    if ((await t.query("select 1 from invoices where id=$1 and annulled_at is not null", [id])).rows.length) { err = "Документът е анулиран и не се редактира. Възстановете го или издайте нов."; return; }
    const r = await readInvoiceForm(t, fd, { id, ...old });
    if (!r.doc) { err = r.err ?? "Грешка във формата."; return; }
    const prev = (await t.query<{ net: number; category: string }>("select net, category from invoices where id=$1", [id])).rows[0];
    const lines = calcLines(r.doc.lines ?? [], old.doc_type === "credit" ? -1 : 1);
    const s = summarize(lines);
    if ((prev.net !== s.net || prev.category !== s.category) && (await t.query("select 1 from assets where invoice_id=$1", [id])).rows.length) { err = "По фактурата е заведен дълготраен актив. Сума и вид не може да се променят, докато активът съществува."; return; }
    await writeInvoice(t, id, r.doc);
    if (old.kind === "out" && old.doc_type === "invoice") await syncInvoiceStock(t, id, r.doc.date, fd.get("auto_stock") === "on" ? Number(fd.get("warehouse_id")) || null : null);
    await setInvoiceCostCenter(t, id, fd);
    await audit(t, "update", "invoice", id, { number: r.doc.number, date: r.doc.date });
  }); } catch (e) { if (e instanceof StockError) err = e.message; else throw e; }
  if (err) back(`${url}/edit`, err);
  done(`${url}?saved=1`);
}

export async function deleteInvoice(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  let err = "", kind = "out";
  await pg.transaction(async (t) => {
    const r = (await t.query<{ date: string; kind: string }>("select date::text, kind from invoices where id=$1", [id])).rows[0];
    if (!r) return;
    kind = r.kind;
    if (r.kind === "out") { err = "Издадените документи не се изтриват, за да няма пропуснати номера. Използвайте „Анулирай“: номерът остава, а документът излиза от дневниците и счетоводството."; return; }
    if (await vatLocked(t, r.date)) { err = LOCKED(r.date); return; }
    err = await invoiceBlockers(t, id);
    if (err) return;
    await unpost(t, "invoice", id);
    await t.query("delete from invoices where id=$1", [id]);
    await audit(t, "delete", "invoice", id, { date: r.date, kind: r.kind });
  });
  if (err) back(`/invoices/${id}`, err);
  done(`/invoices?tab=${kind}&deleted=1`);
}


/**
 * Анулиране на издаден документ (фактура, известие): номерът остава в поредицата, документът излиза от
 * дневниците по ДДС и от счетоводството. Само докато ДДС месецът е отворен, иначе се издава кредитно известие.
 */
export async function annulInvoice(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const reason = str(fd.get("reason"));
  const url = `/invoices/${id}`;
  if (!reason) back(url, "Напишете накратко защо анулирате документа. Причината се пази в дневника.");
  let err = "";
  try { await pg.transaction(async (t) => {
    const r = (await t.query<{ date: string; kind: string; number: string; annulled: boolean }>("select date::text, kind, number, annulled_at is not null annulled from invoices where id=$1", [id])).rows[0];
    if (!r) { err = "Документът не съществува."; return; }
    if (r.annulled) return;
    if (r.kind !== "out") { err = "Анулират се само издадени документи. Получен документ, въведен по грешка, може да изтриете."; return; }
    if (await vatLocked(t, r.date)) { err = `Месецът е приключен по ДДС и документът вероятно е деклариран. Вместо анулиране издайте кредитно известие към него. Ако декларацията още не е подадена, ${openVatMonth(r.date)}.`; return; }
    await dropInvoiceFiscalPayments(t, id);
    err = await invoiceBlockers(t, id);
    if (err) return;
    await syncInvoiceStock(t, id, r.date, null);
    await unpost(t, "invoice", id);
    await t.query("update invoices set annulled_at=now(), annul_reason=$2 where id=$1", [id, reason]);
    await refreshFiscalFor(t, r.date);
    await audit(t, "annul", "invoice", id, { number: r.number, date: r.date, reason });
  }); } catch (e) { if (e instanceof StockError) err = e.message; else throw e; }
  if (err) back(url, err);
  done(`${url}?saved=annulled`);
}

/** Връща анулиран документ: осчетоводява го отново. */
export async function restoreInvoice(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const url = `/invoices/${id}`;
  let err = "";
  await pg.transaction(async (t) => {
    const r = (await t.query<{ date: string; number: string; annulled: boolean }>("select date::text, number, annulled_at is not null annulled from invoices where id=$1", [id])).rows[0];
    if (!r?.annulled) return;
    if (await vatLocked(t, r.date)) { err = LOCKED(r.date); return; }
    await t.query("update invoices set annulled_at=null, annul_reason=null where id=$1", [id]);
    await repostInvoice(t, id);
    await refreshFiscalFor(t, r.date);
    await audit(t, "restore", "invoice", id, { number: r.number, date: r.date });
  });
  if (err) back(url, err);
  done(`${url}?saved=restored`);
}

// ---------- Плащания ----------
export async function updatePayment(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const url = `/bank/${id}`;
  let err = "";
  await pg.transaction(async (t) => {
    const p = (await t.query<{ direction: "in" | "out"; invoice_id: number | null; counter_account: string | null; money_account: string; date: string }>("select direction, invoice_id, counter_account, money_account, date::text from payments where id=$1", [id])).rows[0];
    if (!p) { err = "Плащането не съществува."; return; }
    if (p.counter_account === "46x") { err = "Това плащане е създадено от заплатите и не се редактира тук."; return; }
    const amount = cents(fd.get("amount"));
    if (!(amount > 0)) { err = "Сумата трябва да е положителна."; return; }
    const date = str(fd.get("date"));
    const description = str(fd.get("description")) || "Плащане";
    // „Към какво е“: inv:<фактура> или acc:<сметка> (по-старата форма праща invoice_id/account)
    const link = str(fd.get("link"));
    const invoiceId = link.startsWith("inv:") ? Number(link.slice(4)) || null : link.startsWith("acc:") ? null : p.invoice_id ? Number(fd.get("invoice_id")) || p.invoice_id : null;
    if (invoiceId && invoiceId !== p.invoice_id) {
      const inv = (await t.query<{ kind: string; annulled: boolean }>("select kind, annulled_at is not null annulled from invoices where id=$1", [invoiceId])).rows[0];
      if (!inv || inv.annulled || (inv.kind === "out") !== (p.direction === "in")) { err = "Тази фактура не отговаря на плащането (посока или анулирана)."; return; }
    }
    let counter = invoiceId ? null : p.counter_account;
    if (!invoiceId) {
      const acc = link.startsWith("acc:") ? link.slice(4) : str(fd.get("account"));
      if (acc && (PAY_OTHER.some((o) => o.account === acc) || CASH_OTHER.some((o) => o.account === acc) || ["421", "501", "503"].includes(acc) || /^50\d+$/.test(acc))) counter = acc;
    }
    await t.query("update payments set date=$2, amount=$3, description=$4, invoice_id=$5, counter_account=$6, receipt_no=$7 where id=$1", [id, date, amount, description, invoiceId, counter, str(fd.get("receipt_no")).slice(0, 40) || null]);
    await unpost(t, "payment", id);
    await postPayment(t, id, { date, direction: p.direction, amount, description, invoiceId, counterAccount: counter, moneyAccount: p.money_account });
    await audit(t, "update", "payment", id, { date, amount, description });
    if (p.counter_account === "4982" || counter === "4982" || p.money_account === "4982") await refreshFiscalFor(t, date, p.date);
  });
  if (err) back(url, err);
  done(`${url}?saved=1`);
}

export async function deletePayment(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  let cashDel = false;
  await pg.transaction(async (t) => {
    const p = (await t.query<{ description: string; counter_account: string | null; money_account: string; date: string }>("select description, counter_account, money_account, date::text from payments where id=$1", [id])).rows[0];
    cashDel = p?.money_account === "501";
    await unpost(t, "payment", id);
    await t.query("update pay_items set payment_id=null where payment_id=$1", [id]);
    await t.query("delete from payments where id=$1", [id]);
    await audit(t, "delete", "payment", id, { description: p?.description });
    if (p && (p.counter_account === "4982" || p.money_account === "4982")) await refreshFiscalFor(t, p.date);
    // изтрито плащане на заплати: месецът вече не е изплатен
    const mm = p && (p.counter_account === "421" || p.counter_account === "46x") ? p.description.match(/(\d{2})\.(\d{4})/) : null;
    if (mm) await t.query("update payroll_runs set paid_on=null where year=$1 and month=$2", [Number(mm[2]), Number(mm[1])]);
    const cv = p?.description.match(/граждански договор №(\d+)/i);
    if (cv) await t.query("update civil_contracts set paid_on=null where id=$1", [Number(cv[1])]);
  });
  done(cashDel ? "/cash?deleted=1" : "/bank?deleted=1");
}

// ---------- Контрагенти ----------
export async function saveParty(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")) || 0;
  const name = str(fd.get("name"));
  if (!name) back(id ? `/parties/${id}` : "/parties/new", "Въведете име.");
  const vals = [name, str(fd.get("eik")).replace(/\D/g, ""), str(fd.get("vat_no")).replace(/\s/g, "").toUpperCase(), str(fd.get("country")) || "BG"];
  // проверка само на променените номера (старите данни може да са въведени без проверка)
  const prev = id ? (await pg.query<{ eik: string | null; vat_no: string | null }>("select eik, vat_no from parties where id=$1", [id])).rows[0] : null;
  const here = id ? `/parties/${id}` : "/parties/new";
  if (vals[3] === "BG" && vals[1] !== (prev?.eik ?? "")) { const e = checkEik(vals[1]); if (e) back(here, e); }
  if (vals[2] !== (prev?.vat_no ?? "")) { const e = checkVatNo(vals[2], vals[3] === "BG" ? vals[1] : undefined); if (e) back(here, e); }
  const iban = str(fd.get("iban")).replace(/\s/g, "").toUpperCase();
  if (iban) { const e = checkIban(iban); if (e) back(here, e); }
  const payDays = Math.round(Number(str(fd.get("pay_days")))) ;
  const extra = [str(fd.get("address")) || null, str(fd.get("email")) || null, str(fd.get("phone")) || null, str(fd.get("mol")) || null, iban || null, str(fd.get("bank")) || null,
    payDays >= 0 && payDays <= 365 && str(fd.get("pay_days")) !== "" ? payDays : null, str(fd.get("default_category")) || null, str(fd.get("note")) || null,
    Math.min(100, Math.max(0, parseFloat(str(fd.get("discount_pct")).replace(",", ".")) || 0))];
  const cols = "address=$6, email=$7, phone=$8, mol=$9, iban=$10, bank=$11, pay_days=$12, default_category=$13, note=$14, discount_pct=$15";
  if (id) await pg.query(`update parties set name=$2, eik=$3, vat_no=$4, country=$5, ${cols} where id=$1`, [id, ...vals, ...extra]);
  else {
    const ex = await findParty(pg, { name: vals[0] as string, eik: vals[1] as string, vat: vals[2] as string });
    if (ex) back("/parties/new", `„${ex.name}“ вече е въведен${ex.eik ? ` (ЕИК ${ex.eik})` : ""}. Отворете него от списъка, вместо да добавяте втори.`);
    await pg.query("insert into parties (name, eik, vat_no, country, address, email, phone, mol, iban, bank, pay_days, default_category, note, discount_pct) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)", [...vals, ...extra]);
  }
  done("/parties?saved=1");
}

export async function deleteParty(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  if ((await pg.query("select 1 from invoices where party_id=$1", [id])).rows.length) back(`/parties/${id}`, "Фирмата има фактури и не може да се изтрие.");
  await pg.query("delete from parties where id=$1", [id]);
  done("/parties?deleted=1");
}

// ---------- Служители ----------
export async function updateEmployee(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const egn = str(fd.get("egn"));
  if (!/^\d{10}$/.test(egn)) back(`/employees/${id}/edit`, "ЕГН трябва да е 10 цифри.");
  {
    const prev = (await pg.query<{ egn: string; iban: string | null }>("select egn, iban from employees where id=$1", [id])).rows[0];
    if (egn !== prev?.egn) { const e = checkEgn(egn); if (e) back(`/employees/${id}/edit`, e); }
    const iban = str(fd.get("iban")).replace(/\s/g, "").toUpperCase();
    if (iban && iban !== (prev?.iban ?? "")) { const e = checkIban(iban); if (e) back(`/employees/${id}/edit`, e); }
  }
  const gross = cents(fd.get("gross"));
  {
    // минималната заплата за годината, пропорционално при непълно работно време
    const h = Math.min(8, Math.max(1, Number(fd.get("hours")) || 8)), mw = ratesFor(Number(todayIso().slice(0, 4)), await rateOverrides(pg)).minWage;
    const min = Math.round((mw * h) / 8);
    if (gross < min) back(`/employees/${id}/edit`, `Заплатата е под минималната (${money(min)} при ${h} часа на ден).`);
  }
  const classPct = parseFloat(str(fd.get("class_pct")).replace(",", ".") || "0.6");
  if (!(classPct >= 0.6) || classPct > 5) back(`/employees/${id}/edit`, "Класата трябва да е поне 0,6% на година.");
  const prior = (Number(fd.get("prior_years")) || 0) * 12 + (Number(fd.get("prior_mon")) || 0);
  // промяна на заплатата: записва се от кой месец важи, за да не се променят минали месеци
  await ensurePayrollExt(pg);
  const old = (await pg.query<{ gross: number; start_date: string }>("select gross, start_date::text from employees where id=$1", [id])).rows[0];
  let currentGross = gross;
  if (old && old.gross !== gross) {
    const ym = /^\d{4}-\d{2}$/.test(str(fd.get("gross_from"))) ? str(fd.get("gross_from")) : todayIso().slice(0, 7);
    const from = `${ym}-01`;
    const [fy, fm] = ym.split("-").map(Number);
    if ((await pg.query("select 1 from payroll_runs where approved_at is not null and year*100+month >= $1", [fy * 100 + fm])).rows.length)
      back(`/employees/${id}/edit`, `Заплатите от ${String(fm).padStart(2, "0")}.${fy} нататък вече са одобрени. Изберете месец след последния одобрен или първо отменете одобрението.`);
    if (!(await pg.query("select 1 from salary_history where employee_id=$1", [id])).rows.length)
      await pg.query("insert into salary_history (employee_id, valid_from, gross) values ($1,$2,$3) on conflict do nothing", [id, old.start_date, old.gross]);
    await pg.query("insert into salary_history (employee_id, valid_from, gross) values ($1,$2,$3) on conflict (employee_id, valid_from) do update set gross=excluded.gross", [id, from, gross]);
    // в картона стои заплатата, валидна днес (промяна от бъдещ месец влиза в сила тогава)
    currentGross = (await pg.query<{ gross: number }>("select gross from salary_history where employee_id=$1 and valid_from <= $2 order by valid_from desc limit 1", [id, todayIso()])).rows[0]?.gross ?? gross;
  }
  await pg.query("update employees set name=$2, egn=$3, role=$4, start_date=$5, gross=$6, hours=$7, leave_per_year=$8, prior_months=$9, class_pct=$10, iban=$11 where id=$1",
    [id, str(fd.get("name")), egn, str(fd.get("role")), str(fd.get("start")), currentGross, Number(fd.get("hours")) || 8, Number(fd.get("leave_per_year")) || 20, prior, classPct, str(fd.get("iban")).replace(/\s/g, "").toUpperCase() || null]);
  const carry = Math.max(0, Math.round(Number(str(fd.get("leave_carry")).replace(",", ".")) || 0)), carryYear = Number(fd.get("leave_carry_year")) || null;
  await pg.query("update employees set leave_carry=$2, leave_carry_year=$3 where id=$1", [id, carry, carry ? carryYear : null]);
  const email = str(fd.get("email"));
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back(`/employees/${id}/edit`, "Имейлът не изглежда правилен.");
  await ensureTimesheet(pg);
  await pg.query("update employees set email=$2 where id=$1", [id, email || null]);
  const nkpd = str(fd.get("nkpd")).replace(/\s/g, "");
  if (nkpd && !/^\d{4,8}$/.test(nkpd)) back(`/employees/${id}/edit`, "Кодът по НКПД е от 4 до 8 цифри.");
  await ensureNapCodes(pg);
  await pg.query("update employees set nkpd=$2 where id=$1", [id, nkpd || null]);
  await ensurePayrollExt(pg);
  const tf = str(fd.get("telk_from")) || null, tt = str(fd.get("telk_to")) || null;
  if (tf && tt && tt < tf) back(`/employees/${id}/edit`, "Крайната дата на ТЕЛК е преди началната.");
  await pg.query("update employees set telk_from=$2, telk_to=$3 where id=$1", [id, tf, tf ? tt : null]);
  const ct = str(fd.get("contract_type"));
  if (["labour", "management", "self"].includes(ct)) await pg.query("update employees set contract_type=$2, position_id=$3 where id=$1", [id, ct, Number(fd.get("position_id")) || null]);
  await audit(pg, "update", "employee", id, { name: str(fd.get("name")), gross });
  done(`/employees/${id}?saved=1`);
}

export async function deleteEmployee(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const e = (await pg.query<{ start_date: string }>("select start_date::text from employees where id=$1", [id])).rows[0];
  if (!e) redirect("/employees");
  const [y, m] = e.start_date.split("-").map(Number);
  if ((await pg.query("select 1 from payroll_runs where approved_at is not null and year*100+month >= $1", [y * 100 + m])).rows.length)
    back(`/employees/${id}/edit`, "Има одобрени заплати за този служител. Той не може да се изтрие, а само да се прекрати договорът.");
  await pg.query("delete from leaves where employee_id=$1", [id]);
  await pg.query("delete from employees where id=$1", [id]);
  await audit(pg, "delete", "employee", id);
  done("/employees?deleted=1");
}

export async function deleteLeave(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), emp = Number(fd.get("employee_id"));
  const l = (await pg.query<{ date_from: string; date_to: string }>("select date_from::text, date_to::text from leaves where id=$1", [id])).rows[0];
  if (l) {
    const months = new Set([l.date_from.slice(0, 7), l.date_to.slice(0, 7)].map((s) => s.replace("-", "")));
    const { rows } = await pg.query<{ k: number }>("select year*100+month k from payroll_runs where approved_at is not null");
    if (rows.some((r) => months.has(String(r.k)))) back(`/employees/${emp}`, "Заплатите за този месец вече са одобрени. Първо отменете одобрението.");
    await pg.query("delete from leaves where id=$1", [id]);
  }
  done(`/employees/${emp}`);
}

// ---------- Заплати ----------
export async function unapprovePayroll(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const label = `${String(m).padStart(2, "0")}.${y}`;
  if ((await pg.query("select 1 from payments where description=$1", [`Заплати за ${label}`])).rows.length)
    back(`/payroll?p=${y}-${String(m).padStart(2, "0")}`, "Заплатите вече са изплатени. Първо изтрийте плащанията от раздел Банка.");
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  await pg.transaction(async (t) => {
    await assertOpen(t, last);
    await assertNotReversed(t, (await t.query<{ id: number }>("select id from journal where doc_type='payroll' and (doc_id=$1 or (doc_id is null and date=$2))", [y * 100 + m, last])).rows.map((r) => r.id));
    await t.query("delete from journal where doc_type='payroll' and (doc_id=$1 or (doc_id is null and date=$2))", [y * 100 + m, last]);
    await t.query("delete from payroll_runs where year=$1 and month=$2", [y, m]);
    await deleteSnapshot(t, y, m);
    await audit(t, "unapprove", "payroll", `${y}-${m}`, { year: y, month: m });
  });
  await pg.query("update payroll_runs set paid_on=null where year=$1 and month=$2", [y, m]);
  done(`/payroll?p=${y}-${String(m).padStart(2, "0")}&undone=1`);
}

// ---------- ДДС ----------
export async function reopenVat(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const p = `${y}-${String(m).padStart(2, "0")}`;
  if ((await pg.query("select 1 from payments where counter_account='4539' and vat_year=$1 and vat_month=$2", [y, m])).rows.length)
    back(`/vat?p=${p}`, "За месеца има платен ДДС. Първо изтрийте плащането от раздел Банка.");
  const reason = str(fd.get("reason"));
  if (!reason) back(`/vat?p=${p}`, "Напишете защо отваряте месеца. Причината се пази заедно с историята на декларацията.");
  const first = `${p}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  let err = "";
  await pg.transaction(async (t) => {
    const f = (await t.query<{ id: number; prev_lock: string | null; locked_to: string | null }>(
      "select id, to_char(prev_lock, 'YYYY-MM-DD') prev_lock, to_char(locked_to, 'YYYY-MM-DD') locked_to from vat_filings where year=$1 and month=$2 and reopened_at is null order by version desc limit 1", [y, m])).rows[0];
    const lu = (await t.query<{ d: string | null }>("select to_char(locked_until, 'YYYY-MM-DD') d from settings where id=1")).rows[0]?.d ?? null;
    if (lu && lu >= first) {
      // заключено е при приключването на този месец: връщаме предишното заключване
      if (f?.locked_to && lu === f.locked_to && f.locked_to === last) {
        await t.query("update settings set locked_until=$1 where id=1", [f.prev_lock]);
        await audit(t, "unlock", "period", null, { locked_until: f.prev_lock, previous: lu, reason: `ДДС ${p} отворен отново` });
      } else {
        err = `Счетоводството е заключено до ${lu.split("-").reverse().join(".")}. Първо отворете по-късните месеци по ДДС или [отключете периода](/settings#lock) от „Данни за фирмата“.`;
        return;
      }
    }
    await unpost(t, "vat_close", y * 100 + m);
    await t.query("delete from vat_periods where year=$1 and month=$2", [y, m]);
    if (f) await t.query("update vat_filings set reopened_at=now(), reopen_reason=$2 where id=$1", [f.id, reason]);
    await audit(t, "reopen", "vat", `${y}-${m}`, { year: y, month: m, reason });
  });
  if (err) back(`/vat?p=${p}`, err);
  done(`/vat?p=${p}&reopened=1`);
}

const TO_IN: Record<string, string> = { products: "materials", goods: "materials", services: "services", other: "other", advance: "advance" };
const TO_OUT: Record<string, string> = { materials: "goods", fuel: "goods", rent: "services", utilities: "services", services: "services", other: "other", advance: "advance", asset: "other" };

/**
 * Сгрешена посока: документът е записан като издаден, а е получен (или обратно). Сменя посоката,
 * вида на разхода/прихода и го осчетоводява наново. Само докато ДДС месецът е отворен и няма плащания и др.
 */
export async function flipInvoiceKind(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const url = `/invoices/${id}`;
  let err = "";
  try { await pg.transaction(async (t) => {
    const r = (await t.query<{ date: string; kind: "out" | "in"; number: string; party_id: number; annulled: boolean; rc_type: string | null }>(
      "select date::text, kind, number, party_id, annulled_at is not null annulled, rc_type from invoices where id=$1", [id])).rows[0];
    if (!r) { err = "Документът не съществува."; return; }
    if (r.annulled) { err = "Документът е анулиран. Първо го възстановете."; return; }
    if (await vatLocked(t, r.date)) { err = LOCKED(r.date); return; }
    await dropInvoiceFiscalPayments(t, id);
    err = await invoiceBlockers(t, id);
    if (err) return;
    const to = r.kind === "out" ? "in" : "out";
    const dup = to === "out"
      ? await t.query("select 1 from invoices where kind='out' and ltrim(number,'0')=ltrim($1,'0') and id<>$2", [r.number, id])
      : await t.query("select 1 from invoices where kind='in' and party_id=$3 and ltrim(number,'0')=ltrim($1,'0') and id<>$2", [r.number, id, r.party_id]);
    if (dup.rows.length) { err = `Вече има ${to === "out" ? "издаден" : "получен от същия контрагент"} документ с № ${r.number}.`; return; }
    if (r.kind === "out") await syncInvoiceStock(t, id, r.date, null);
    const map = to === "in" ? TO_IN : TO_OUT;
    await t.query("update invoice_lines set category=coalesce(($2::jsonb)->>category, 'other') where invoice_id=$1", [id, JSON.stringify(map)]);
    await t.query(`update invoices set kind=$2, category=coalesce(($3::jsonb)->>category, 'other'), no_receipt=false, partial_credit=false,
      rc_type=case when $2='in' then rc_type else null end, rc_vat=case when $2='in' then rc_vat else 0 end where id=$1`, [id, to, JSON.stringify(map)]);
    await unpost(t, "invoice", id);
    await repostInvoice(t, id);
    await refreshFiscalFor(t, r.date);
    await audit(t, "update", "invoice", id, { number: r.number, kind: { from: r.kind, to } });
  }); } catch (e) { if (e instanceof StockError) err = e.message; else throw e; }
  if (err) back(url, err);
  done(`${url}?saved=1`);
}
