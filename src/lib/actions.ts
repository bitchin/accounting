"use server";
import { money } from "./format.ts";
import { requireRole } from "./access";
import { ensureAttachments } from "./attachments";
import { CASH_LIMIT } from "./accounts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db, createInvoice, createPayment, postPayroll, vatLocked } from "./db";
import { readInvoiceForm } from "./invoice-form";
import { setInvoiceCostCenter } from "./costcenters";
import { ruleKey } from "./bank-rules";
import { StockError, syncInvoiceStock } from "./stock-core";

const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

export async function saveInvoice(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const kind = str(fd.get("kind")) === "in" ? "in" : "out";
  const ref = Number(fd.get("ref_invoice_id")) || 0;
  const backUrl = ref ? `/invoices/${ref}/note?type=${str(fd.get("doc_type"))}` : `/invoices/new${kind === "in" ? "?kind=in" : ""}`;
  let err = "", id = 0;
  try { await pg.transaction(async (t) => {
    if (await vatLocked(t, str(fd.get("date")))) { err = `Месецът е приключен по ДДС. Изберете дата в отворен месец или ${openVatMonth(str(fd.get("date")))}.`; return; }
    const r = await readInvoiceForm(t, fd);
    if (!r.doc) { err = r.err ?? "Грешка във формата."; return; }
    id = await createInvoice(t, r.doc);
    if (r.doc.kind === "out" && (r.doc.docType ?? "invoice") === "invoice" && fd.get("auto_stock") === "on") await syncInvoiceStock(t, id, r.doc.date, Number(fd.get("warehouse_id")) || null);
    await setInvoiceCostCenter(t, id, fd);
    const fromDoc = Number(fd.get("from_doc")) || 0;
    if (fromDoc) await t.query("update sales_docs set invoice_id=$2, status=case when kind='proforma' then 'платена' else status end where id=$1 and invoice_id is null", [fromDoc, id]);
    const scan = Number(fd.get("scan_attachment")) || 0;
    if (scan) { await ensureAttachments(t); await t.query("update attachments set entity_id=$2 where id=$1 and entity='invoice' and entity_id=0", [scan, id]); }
    await audit(t, "create", "invoice", id, { number: r.doc.number, date: r.doc.date, kind: r.doc.kind });
  }); } catch (e) { if (e instanceof StockError) err = e.message; else throw e; }
  if (err) redirect(`${backUrl}${backUrl.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
  revalidatePath("/", "layout");
  redirect(`/invoices/${id}?saved=new`);
}

export async function savePayment(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const invoiceId = Number(fd.get("invoice_id")) || null;
  const cash = fd.get("money_account") === "501";
  const bankAcc = cash ? "501" : /^50[34]\d*$/.test(str(fd.get("money_account"))) ? str(fd.get("money_account")) : "503";
  const counterOk = (a: string) => !a || a !== bankAcc;
  const backUrl = cash ? "/cash/new" : "/bank/new";
  const amount = cents(fd.get("amount"));
  if (!(amount > 0)) redirect(`${backUrl}?err=${encodeURIComponent("Сумата трябва да е положителна.")}`);
  if (!counterOk(str(fd.get("account")))) redirect(`${backUrl}?err=${encodeURIComponent("Изберете различна сметка за превода.")}`);
  if (cash && amount >= CASH_LIMIT) redirect(`${backUrl}?err=${encodeURIComponent("Плащания от 10 000 лв. (5 112,92 €) нагоре не може да са в брой. Платете по банка.")}`);
  if (cash && (invoiceId ? (await pg.query<{ kind: string }>("select kind from invoices where id=$1", [invoiceId])).rows[0]?.kind === "in" : str(fd.get("direction")) === "out")) {
    const have = Number((await pg.query<{ s: string }>("select coalesce(sum(debit-credit),0) s from journal_lines where account='501'")).rows[0].s);
    if (amount > have) redirect(`${backUrl}?err=${encodeURIComponent(`В касата има само ${money(have)}. Касата не може да е на минус. Първо запишете теглене от банката.`)}`);
  }
  await pg.transaction(async (t) => {
    let direction = str(fd.get("direction")) as "in" | "out";
    let description = str(fd.get("description"));
    if (invoiceId) {
      const { rows } = await t.query<{ kind: string; number: string }>("select kind, number from invoices where id=$1", [invoiceId]);
      direction = rows[0].kind === "out" ? "in" : "out";
      if (!description) description = `${direction === "in" ? "Плащане от клиент" : "Плащане към доставчик"}, ф-ра ${rows[0].number}`;
    }
    const pid = await createPayment(t, { date: str(fd.get("date")), direction, amount, description: description || "Плащане", invoiceId, counterAccount: invoiceId ? null : str(fd.get("account")) || "498", moneyAccount: bankAcc });
    const receipt = str(fd.get("receipt_no")).slice(0, 40);
    if (receipt) await t.query("update payments set receipt_no=$2 where id=$1", [pid, receipt]);
    await audit(t, "create", "payment", pid, { date: str(fd.get("date")), direction, amount, invoiceId });
  });
  revalidatePath("/", "layout");
  redirect(cash ? "/cash" : `/bank?acc=${bankAcc}`);
}

export async function hireEmployee(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const { rows } = await pg.query<{ id: number }>("insert into employees (name, egn, role, start_date, gross, hours) values ($1,$2,$3,$4,$5,$6) returning id",
    [str(fd.get("name")), str(fd.get("egn")), str(fd.get("role")), str(fd.get("start")), cents(fd.get("gross")), Number(fd.get("hours")) || 8]);
  await audit(pg, "create", "employee", rows[0].id, { name: str(fd.get("name")) });
  revalidatePath("/", "layout");
  redirect(`/employees/${rows[0].id}?new=1`);
}

export async function addLeave(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("employee_id"));
  const from = str(fd.get("from")), to = str(fd.get("to")) || from;
  if (to < from) redirect(`/employees/${id}?err=${encodeURIComponent("Крайната дата е преди началната.")}`);
  const kind = str(fd.get("kind"));
  if (!["paid", "other_paid", "unpaid", "sick", "child"].includes(kind)) redirect(`/employees/${id}?err=${encodeURIComponent("Изберете вида на отсъствието.")}`);
  const [y, m] = from.split("-").map(Number), [y2, m2] = to.split("-").map(Number);
  const error = await pg.transaction(async (t) => {
    if ((await t.query("select 1 from payroll_runs where approved_at is not null and (year*100+month) between $1 and $2", [y * 100 + m, y2 * 100 + m2])).rows.length)
      return "Заплатите за период от отсъствието вече са одобрени. Първо отменете одобрението в раздел Заплати.";
    if ((await t.query("select 1 from leaves where employee_id=$1 and date_from <= $3::date and date_to >= $2::date", [id, from, to])).rows.length)
      return "Отсъствието се припокрива с вече записано отсъствие. Проверете датите.";
    await t.query("insert into leaves (employee_id, kind, date_from, date_to, note, sheet_no, sick_reason, sheet_issued_on) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, kind, from, to, str(fd.get("note")), kind === "sick" ? str(fd.get("sheet_no")) || null : null, kind === "sick" ? str(fd.get("sick_reason")) || "общо заболяване" : kind === "child" || kind === "other_paid" ? str(fd.get("reason")) || null : null, kind === "sick" ? str(fd.get("sheet_issued_on")) || null : null]);
    return null;
  });
  if (error) redirect(`/employees/${id}?err=${encodeURIComponent(error)}`);
  revalidatePath("/", "layout");
  redirect(`/employees/${id}`);
}

export async function approvePayroll(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  await pg.transaction(async (t) => {
    const { rows } = await t.query("select 1 from payroll_runs where year=$1 and month=$2 and approved_at is not null", [y, m]);
    if (!rows.length) { await postPayroll(t, y, m); await audit(t, "approve", "payroll", `${y}-${m}`, { year: y, month: m }); }
  });
  revalidatePath("/", "layout");
  redirect(`/payroll?p=${y}-${String(m).padStart(2, "0")}&ok=1`);
}

import type { StatementLine } from "./statement";
import { ownWords, stmtKey, suggest } from "./matching";
import { rematchCore, type RematchCounts } from "./rematch";
import { PAY_OTHER } from "./accounts";

export async function matchStatement(lines: StatementLine[]) {
  await requireRole("accountant");
  return suggest(lines.slice(0, 2000));
}

export async function importStatement(items: { line: StatementLine; invoiceId: number | null; account: string | null; alloc?: { id: number; amount: number }[] }[], moneyAccount = "503", enrich: { id: number; line: StatementLine }[] = []) {
  await requireRole("accountant");
  const pg = await db();
  if (!/^50[34]\d*$/.test(moneyAccount) || !(await pg.query("select 1 from accounts where code=$1", [moneyAccount])).rows.length) throw new Error("Невалидна банкова сметка");
  let n = 0;
  let rem: RematchCounts | null = null;
  await pg.transaction(async (t) => {
    for (const { line: l, invoiceId, account, alloc } of items) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date) || !(l.amount > 0) || (l.direction !== "in" && l.direction !== "out")) throw new Error("Невалиден ред в извлечението");
      const label = [l.counterparty, l.description].filter(Boolean).join(" · ") || "Плащане по извлечение";
      const key = stmtKey(l);
      const mark = (id: number) => t.query("update payments set stmt_key=$2 where id=$1", [id, key]);
      // едно плащане за една или няколко фактури; ако сумата е повече, остатъкът е „за уточнение“
      const parts = alloc?.length ? alloc : invoiceId ? [{ id: invoiceId, amount: l.amount }] : [];
      if (parts.length) {
        let rest = l.amount;
        for (const a of parts) {
          const amt = Math.min(Math.round(a.amount), rest);
          if (!(amt > 0)) continue;
          const { rows } = await t.query<{ kind: string }>("select kind from invoices where id=$1", [a.id]);
          if (!rows[0] || (rows[0].kind === "out") !== (l.direction === "in")) throw new Error("Фактурата не отговаря на посоката на плащането");
          await mark(await createPayment(t, { date: l.date, direction: l.direction, amount: amt, description: label, invoiceId: a.id, moneyAccount }));
          rest -= amt;
        }
        if (rest > 0) await mark(await createPayment(t, { date: l.date, direction: l.direction, amount: rest, description: label, counterAccount: "498", moneyAccount }));
      } else {
        const acc = PAY_OTHER.find((o) => o.account === account)?.account ?? "498";
        await mark(await createPayment(t, { date: l.date, direction: l.direction, amount: l.amount, description: label, counterAccount: acc, moneyAccount }));
        // запомняме избора: следващия път същата фирма се предлага със същата сметка
        const rk = ruleKey(l);
        if (rk && acc !== "498" && acc !== "4981" && acc !== "4982" && acc !== "602") await t.query("insert into bank_rules (rule_key, direction, account) values ($1,$2,$3) on conflict (rule_key, direction) do update set account=$3, uses=bank_rules.uses+1, updated_at=now()", [rk, l.direction, acc]);
      }
      n++;
    }
    // вече записани плащания с по-кратко основание: допълваме го и засичаме наново
    let from = "";
    for (const { id, line: l } of enrich.slice(0, 5000)) {
      const label = [l.counterparty, l.description].filter(Boolean).join(" · ");
      const r = await t.query("update payments set description=$2, stmt_key=$3 where id=$1 and stmt_key is null and date=$4 and amount=$5 and direction=$6 returning id", [id, label, stmtKey(l), l.date, l.amount, l.direction]);
      if (r.rows.length && (!from || l.date < from)) from = l.date;
    }
    if (from) rem = await rematchCore(t, from, await ownWords(t));
  });
  revalidatePath("/", "layout");
  return { saved: n, rematch: rem as RematchCounts | null };
}

import { scanUpload, type ScanResult } from "./scan";
export type { ScanResult } from "./scan";

export async function scanInvoice(fd: FormData): Promise<ScanResult> {
  const who = await requireRole("accountant");
  const img = async (x: FormDataEntryValue | null) => x instanceof File && x.size && x.size < 8 * 1024 * 1024 && x.type === "image/jpeg" ? { bytes: Buffer.from(await x.arrayBuffer()), mime: x.type } : null;
  const extras = (await Promise.all(fd.getAll("img").slice(0, 4).map(img))).filter((x) => !!x);
  const r = await scanUpload(fd.get("file"), who.user.name || who.user.username, undefined, extras, (await img(fd.get("main"))) ?? undefined);
  if (r.ok && "fiscal" in r) return { ok: false, code: "fiscal", message: "Това е отчет от касов апарат, а не фактура. Качете го в „Моят месец“ → „Документи за месеца“ или го въведете в [ДДС → Касов апарат](/vat/fiscal)." };
  return r;
}

import { closeVat } from "./db";
import { openVatMonth } from "./places";

export async function closeVatMonth(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  await pg.transaction(async (t) => {
    const { rows } = await t.query("select 1 from vat_periods where year=$1 and month=$2", [y, m]);
    if (!rows.length) { await closeVat(t, y, m, { lock: fd.get("lock") === "on" }); await audit(t, "close", "vat", `${y}-${m}`, { year: y, month: m, lock: fd.get("lock") === "on" }); }
  });
  revalidatePath("/", "layout");
  redirect(`/vat?p=${y}-${String(m).padStart(2, "0")}&closed=1`);
}

export async function payVat(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const y = Number(fd.get("year")), m = Number(fd.get("month"));
  const amount = cents(fd.get("amount"));
  if (!(amount > 0)) throw new Error("Невалидна сума");
  await pg.transaction(async (t) => {
    await createPayment(t, { date: str(fd.get("date")), direction: "out", amount, description: `ДДС за ${String(m).padStart(2, "0")}.${y} (НАП)`, counterAccount: "4539", vatPeriod: [y, m] });
  });
  revalidatePath("/", "layout");
  redirect(`/vat?p=${y}-${String(m).padStart(2, "0")}&paid=1`);
}
