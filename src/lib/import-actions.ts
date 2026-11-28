"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "./access";
import { assertOpen, audit, createInvoice, db, duplicateNumber, post } from "./db";
import { EXPENSE_CATS, INCOME_CATS } from "./accounts";
import { BGN_RATE, validate, type ImportCurrency, type ImportKind, type InvoiceIn, type ItemIn, type Opening, type Party } from "./import-core";

export type ImportResult = { ok: boolean; saved: number; skipped: number; messages: string[] };
const CLASS_TYPE: Record<string, string> = { "1": "E", "2": "A", "3": "A", "4": "L", "5": "A", "6": "X", "7": "I" };
const fmt = (c: number) => (c / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const bg = (d: string) => d.split("-").reverse().join(".");

async function ensureParties(pg: Awaited<ReturnType<typeof db>>) {
  await pg.exec("alter table parties add column if not exists address text");
}

export async function importRows(kind: ImportKind, rows: string[][], map: Record<string, number>, opts: { date?: string; outCat?: string; inCat?: string; updateExisting?: boolean; currency?: ImportCurrency } = {}): Promise<ImportResult> {
  await requireRole("accountant");
  if (!Array.isArray(rows) || rows.length > 20000) return { ok: false, saved: 0, skipped: 0, messages: ["Файлът е твърде голям (до 20 000 реда)."] };
  const currency: ImportCurrency = opts.currency === "BGN" ? "BGN" : "EUR";
  const checked = validate(kind, rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : [])), map ?? {}, currency);
  const bad = checked.filter((c) => c.errors.length);
  if (bad.length) return { ok: false, saved: 0, skipped: 0, messages: bad.slice(0, 20).map((b) => (b.row ? `Ред ${b.row}: ${b.errors.join("; ")}` : b.errors.join("; "))) };
  const vals = checked.map((c) => c.value!);
  const pg = await db();
  let res: ImportResult;
  if (kind === "opening") res = await importOpening(pg, vals as Opening[], opts.date ?? "", currency === "BGN");
  else if (kind === "parties") res = await importParties(pg, vals as Party[], !!opts.updateExisting);
  else if (kind === "invoices") res = await importInvoices(pg, vals as InvoiceIn[], opts);
  else res = await importItems(pg, vals as ItemIn[], opts.date ?? "");
  if (res.saved && currency === "BGN") res.messages.push(`Сумите от файла са в левове и са превърнати в евро по курс ${String(BGN_RATE).replace(".", ",")}.`);
  if (res.saved) { await audit(pg, "import", kind, null, { saved: res.saved, skipped: res.skipped, currency }); revalidatePath("/", "layout"); }
  return res;
}

async function importOpening(pg: Awaited<ReturnType<typeof db>>, list: Opening[], date: string, converted = false): Promise<ImportResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, saved: 0, skipped: 0, messages: ["Изберете дата на началните салда."] };
  const by = new Map<string, Opening>();
  for (const o of list) {
    const p = by.get(o.code) ?? { code: o.code, name: o.name, debit: 0, credit: 0 };
    p.debit += o.debit; p.credit += o.credit; if (!p.name) p.name = o.name; by.set(o.code, p);
  }
  const lines: [string, number, number][] = [...by.values()].map((o) => { const n = o.debit - o.credit; return [o.code, n > 0 ? n : 0, n < 0 ? -n : 0] as [string, number, number]; }).filter((l) => l[1] || l[2]);
  let d = lines.reduce((s, l) => s + l[1], 0), c = lines.reduce((s, l) => s + l[2], 0);
  // при превръщане от левове всяко салдо се закръглява до цент: малката разлика е от закръглянето (до 1 цент на сметка)
  let rounding = 0;
  if (converted && d !== c && Math.abs(d - c) <= lines.length) {
    rounding = c - d;
    lines.push(rounding > 0 ? ["609", rounding, 0] : ["709", 0, -rounding]);
    if (rounding > 0) d += rounding; else c -= rounding;
  }
  if (d !== c) return { ok: false, saved: 0, skipped: 0, messages: [`Салдата не балансират: дебит ${fmt(d)}, кредит ${fmt(c)}, разлика ${fmt(Math.abs(d - c))}. Проверете дали файлът съдържа всички сметки, включително 121/122/123.`] };
  const later = (await pg.query<{ d: string | null }>("select min(date)::text d from journal where doc_type<>'opening'")).rows[0].d;
  if (later && later < date) return { ok: false, saved: 0, skipped: 0, messages: [`Има записи преди ${bg(date)} (първият е от ${bg(later)}). Началните салда трябва да са към по-ранна дата.`] };
  const known = new Map((await pg.query<{ code: string; type: string }>("select code, type from accounts")).rows.map((r) => [r.code, r.type]));
  const created: string[] = [];
  try {
    await pg.transaction(async (t) => {
      await assertOpen(t, date);
      for (const [code] of lines) if (!known.has(code)) {
        const parent = [...known.keys()].filter((k) => code.startsWith(k)).sort((a, b) => b.length - a.length)[0];
        const type = parent ? known.get(parent)! : CLASS_TYPE[code[0]] ?? "A";
        await t.query("insert into accounts (code, name, type) values ($1,$2,$3)", [code, by.get(code)?.name || `Сметка ${code}`, type]);
        known.set(code, type); created.push(code);
      }
      await t.query("delete from journal where doc_type='opening'");
      await post(t, date, "opening", null, "Начални салда (импорт)", lines);
    });
  } catch (e) { return { ok: false, saved: 0, skipped: 0, messages: [e instanceof Error ? e.message : String(e)] }; }
  return { ok: true, saved: lines.length, skipped: 0, messages: [`Записани са салдата на ${lines.length} сметки към ${bg(date)}, общо ${fmt(d)}.`, ...(created.length ? [`Добавени нови сметки: ${created.join(", ")}.`] : []),
    ...(rounding ? [`Разлика от закръгляне при превръщането в евро ${fmt(Math.abs(rounding))} е записана в сметка ${rounding > 0 ? "609" : "709"}.`] : [])] };
}

async function importParties(pg: Awaited<ReturnType<typeof db>>, list: Party[], update: boolean): Promise<ImportResult> {
  await ensureParties(pg);
  let saved = 0, skipped = 0;
  const msgs: string[] = [];
  await pg.transaction(async (t) => {
    for (const p of list) {
      const ex = (await t.query<{ id: number }>(p.eik ? "select id from parties where eik=$1" : "select id from parties where lower(name)=lower($1) and coalesce(eik,'')=''", [p.eik || p.name])).rows[0];
      if (ex) {
        if (update) { await t.query("update parties set name=$2, vat_no=coalesce(nullif($3,''),vat_no), country=$4, address=coalesce(nullif($5,''),address) where id=$1", [ex.id, p.name, p.vat_no, p.country, p.address]); saved++; }
        else { skipped++; if (msgs.length < 10) msgs.push(`„${p.name}“ вече съществува${p.eik ? ` (ЕИК ${p.eik})` : ""}, пропуснат.`); }
        continue;
      }
      await t.query("insert into parties (name, eik, vat_no, country, address) values ($1,$2,$3,$4,$5)", [p.name, p.eik || null, p.vat_no || null, p.country, p.address || null]);
      saved++;
    }
  });
  return { ok: true, saved, skipped, messages: [`Записани: ${saved}. Пропуснати като дубликати: ${skipped}.`, ...msgs] };
}

async function importInvoices(pg: Awaited<ReturnType<typeof db>>, list: InvoiceIn[], opts: { outCat?: string; inCat?: string }): Promise<ImportResult> {
  await ensureParties(pg);
  const outCat = INCOME_CATS.some((c) => c.key === opts.outCat) ? opts.outCat! : "services";
  const inCat = EXPENSE_CATS.some((c) => c.key === opts.inCat && c.key !== "asset") ? opts.inCat! : "other";
  let saved = 0, skipped = 0;
  const msgs: string[] = [];
  for (const [i, v] of list.entries()) {
    try {
      await pg.transaction(async (t) => {
        let pid = v.eik ? (await t.query<{ id: number }>("select id from parties where eik=$1", [v.eik])).rows[0]?.id : undefined;
        if (!pid && v.party) pid = (await t.query<{ id: number }>("select id from parties where lower(name)=lower($1)", [v.party])).rows[0]?.id;
        if (!pid) pid = (await t.query<{ id: number }>("insert into parties (name, eik, country) values ($1,$2,'BG') returning id", [v.party || `ЕИК ${v.eik}`, v.eik || null])).rows[0].id;
        if (await duplicateNumber(t, v.kind, v.number, pid)) throw new Error(`№ ${v.number} вече е въведена`);
        const credit = v.net < 0;
        await createInvoice(t, { kind: v.kind, number: v.number, partyId: pid, date: v.date, due: v.due || v.date, description: v.description || (v.kind === "out" ? "Продажба (импорт)" : "Покупка (импорт)"),
          category: v.kind === "out" ? outCat : inCat, net: Math.abs(v.net), vatRate: v.rate, docType: credit ? "credit" : "invoice" });
      });
      saved++;
    } catch (e) {
      skipped++;
      if (msgs.length < 15) msgs.push(`Ред ${i + 2} (${v.number}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { ok: saved > 0 || !skipped, saved, skipped, messages: [`Записани фактури: ${saved}. Пропуснати: ${skipped}.`, ...msgs] };
}

async function importItems(pg: Awaited<ReturnType<typeof db>>, list: ItemIn[], date: string): Promise<ImportResult> {
  if (list.some((x) => x.qty > 0) && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, saved: 0, skipped: 0, messages: ["Изберете дата на началната наличност."] };
  let saved = 0, skipped = 0, value = 0;
  const msgs: string[] = [];
  try {
    await pg.transaction(async (t) => {
      const wh = (await t.query<{ id: number }>("select min(id) id from warehouses")).rows[0]?.id;
      if (!wh) throw new Error("Няма склад. Отворете „Склад“ веднъж, за да се създаде основният.");
      let moveId: number | null = null;
      for (const it of list) {
        const ex = (await t.query<{ id: number }>("select id from stock_items where code=$1", [it.code])).rows[0];
        if (ex) { skipped++; if (msgs.length < 10) msgs.push(`Код ${it.code} вече съществува, пропуснат.`); continue; }
        const id = (await t.query<{ id: number }>("insert into stock_items (code, name, unit, type, price) values ($1,$2,$3,$4,$5) returning id", [it.code, it.name, it.unit, it.type, it.price])).rows[0].id;
        saved++;
        if (it.qty > 0) {
          if (!moveId) moveId = (await t.query<{ id: number }>("insert into stock_moves (date, type, warehouse_id, source, note) values ($1,'receipt',$2,'opening','Начална наличност (импорт)') returning id", [date, wh])).rows[0].id;
          const amount = Math.round(it.qty * it.cost);
          await t.query("insert into stock_move_lines (move_id, item_id, warehouse_id, qty, amount) values ($1,$2,$3,$4,$5)", [moveId, id, wh, it.qty, amount]);
          value += amount;
        }
      }
    });
  } catch (e) { return { ok: false, saved: 0, skipped: 0, messages: [e instanceof Error ? e.message : String(e)] }; }
  return { ok: true, saved, skipped, messages: [`Записани артикули: ${saved}. Пропуснати: ${skipped}.`, ...(value ? [`Начална наличност на стойност ${fmt(value)} без счетоводен запис: тази стойност трябва да е в началните салда на сметки 302/303/304.`] : []), ...msgs] };
}
