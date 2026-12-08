"use server";
// Опростеният екран: бързо записване на разчетена фактура и изпращане към счетоводителя
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "./access";
import { activeCompanyId, audit, createInvoice, dataDir, db, listCompanies, vatLocked } from "./db";
import { ensureAttachments, saveAttachment } from "./attachments";
import { ensureInbox } from "./inbox";
import { readInvoiceForm } from "./invoice-form";
import type { Prefill } from "@/app/invoices/new/InvoiceForm";

export type QuickResult = { ok: true; id: number; number: string } | { ok: false; err: string };

/** Записва фактура направо от разчетените данни (без формата). */
export async function quickSaveInvoice(data: { kind: "out" | "in"; prefill: Prefill; scanFile?: number; docType?: "invoice" | "credit" | "debit"; refInvoiceId?: number }): Promise<QuickResult> {
  const who = await requireRole("accountant");
  const p = { ...data.prefill };
  // променена фирма в прегледа: първо се търси съществуваща по ЕИК, после по точно име, за да няма двойни контрагенти
  if (!p.partyId && (p.eik || p.partyName)) {
    const { rows } = await (await db()).query<{ id: number }>("select id from parties where ($1<>'' and eik=$1) or ($2<>'' and lower(name)=lower($2)) order by (eik=$1) desc, id limit 1", [p.eik.replace(/\D/g, ""), p.partyName.trim()]);
    if (rows[0]) p.partyId = String(rows[0].id);
  }
  const fd = new FormData();
  fd.set("kind", data.kind);
  if (data.docType === "credit" || data.docType === "debit") { fd.set("doc_type", data.docType); if (data.refInvoiceId) fd.set("ref_invoice_id", String(data.refInvoiceId)); }
  if (p.partyId) fd.set("party_id", p.partyId);
  else { fd.set("party_name", p.partyName); fd.set("eik", p.eik); if (p.foreign) fd.set("eu", "on"); }
  fd.set("number", p.number); fd.set("date", p.date); fd.set("due", p.due || p.date); fd.set("description", p.description); fd.set("category", p.category);
  if (p.paymentMethod) fd.set("payment_method", p.paymentMethod);
  if (p.currency && p.currency !== "EUR") { fd.set("currency", p.currency); fd.set("fx_rate", p.fxRate ?? ""); }
  const zeroReason = data.kind === "out" && p.foreign ? "vod" : "other0";
  // известията идват понякога с минус: цената се записва положителна, видът на документа казва, че намалява
  for (const l of p.lines?.length ? p.lines : [{ description: p.description, unit: "бр.", qty: "1", price: p.price, rate: p.rate, reason: null, category: p.category }]) {
    fd.append("line_desc", l.description || p.description || "—"); fd.append("line_unit", l.unit || "бр."); fd.append("line_qty", l.qty || "1");
    fd.append("line_price", String(l.price).trim().replace(/^-\s*/, "")); fd.append("line_rate", l.rate); fd.append("line_reason", l.rate === "0" ? l.reason || zeroReason : ""); fd.append("line_cat", l.category || p.category);
  }
  if (!p.date) return { ok: false, err: "Не разчетох датата. Отворете „Прегледай“ и я въведете." };
  const pg = await db();
  let res: QuickResult = { ok: false, err: "Грешка при записа." };
  await pg.transaction(async (t) => {
    if (await vatLocked(t, p.date)) { res = { ok: false, err: "Месецът на фактурата е приключен по ДДС. Обърнете се към счетоводителя." }; return; }
    const r = await readInvoiceForm(t, fd);
    if (!r.doc) { res = { ok: false, err: r.err ?? "Грешка в данните." }; return; }
    const id = await createInvoice(t, r.doc);
    if (data.scanFile) { await ensureAttachments(t); await t.query("update attachments set entity_id=$2 where id=$1 and entity='invoice' and entity_id=0", [data.scanFile, id]); }
    await audit(t, "create", "invoice", id, { number: r.doc.number, date: r.doc.date, kind: r.doc.kind, via: "simple", by: who.user.username });
    res = { ok: true, id, number: r.doc.number };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Когато разчитането не е възможно: файлът отива при счетоводителя („Документи за счетоводителя“). */
export async function sendToAccountant(fd: FormData): Promise<{ ok: boolean; err?: string }> {
  const r = await requireRole("viewer");
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) return { ok: false, err: "Няма файл." };
  if (f.size > 10 * 1024 * 1024) return { ok: false, err: `„${f.name}“ е по-голям от 10 MB.` };
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid)!;
  const dir = path.join(c.legacy ? dataDir() : path.join(dataDir(), "companies", cid), "inbox");
  fs.mkdirSync(dir, { recursive: true });
  const pg = await db();
  await ensureInbox(pg);
  const ext = (path.extname(f.name) || "").toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 6);
  const stored = `${randomUUID()}${ext}`;
  fs.writeFileSync(path.join(dir, stored), Buffer.from(await f.arrayBuffer()));
  await pg.query("insert into inbox_docs (file_name, stored, mime, size, note, uploaded_by) values ($1,$2,$3,$4,$5,$6)",
    [f.name.slice(0, 200), stored, f.type || "application/octet-stream", f.size, String(fd.get("note") ?? ""), r.user.name || r.user.username]);
  await audit(pg, "upload", "inbox", null, { files: 1, via: "simple" });
  revalidatePath("/inbox");
  return { ok: true };
}

/** Файл, който не можа да бъде разчетен, но ще се попълни на ръка: пази се като прикачен (още без фактура) и се връзва при записа. */
export async function stashScan(fd: FormData): Promise<{ ok: true; id: number } | { ok: false; err: string }> {
  const who = await requireRole("accountant");
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) return { ok: false, err: "Няма файл." };
  if (f.size > 15 * 1024 * 1024) return { ok: false, err: "Файлът е по-голям от 15 MB." };
  const id = await saveAttachment(await db(), "invoice", 0, { name: f.name || "dokument.pdf", type: f.type || "application/pdf", bytes: Buffer.from(await f.arrayBuffer()) }, who.user.name || who.user.username);
  return { ok: true, id };
}

/** Вече въведените контрагенти за подсказките при преглед на разчетените документи. */
export async function partySuggestions(): Promise<{ id: number; name: string; eik: string }[]> {
  await requireRole("accountant");
  const { rows } = await (await db()).query<{ id: number; name: string; eik: string | null }>(
    "select p.id, p.name, p.eik from parties p left join (select party_id, count(*) n from invoices group by party_id) i on i.party_id=p.id order by coalesce(i.n,0) desc, p.name limit 2000");
  return rows.map((r) => ({ id: r.id, name: r.name, eik: r.eik ?? "" }));
}

/** Незаписан документ в списъка за преглед: файлът на сървъра и докъде е стигнал (разчетени данни, поправки, грешка). */
export type Draft = { source?: string; pages?: number[]; status?: "ready" | "error" | "skipped"; msg?: string; code?: string; kind?: "out" | "in"; scan?: unknown; fiscal?: unknown };
export type PendingScan = { id: number; name: string; mime: string; size: number; at: string; by: string | null; draft: Draft | null };

/** Качени за разчитане документи, които още не са записани (файлът е пазен, но не е вързан с фактура или отчет). */
export async function pendingScans(): Promise<PendingScan[]> {
  await requireRole("accountant");
  const pg = await db();
  await ensureAttachments(pg);
  const { rows } = await pg.query<{ id: number; file_name: string; mime: string; size: number; at: string; uploaded_by: string | null; data: Draft | null }>(
    `select a.id, a.file_name, a.mime, a.size, to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') at, a.uploaded_by, d.data
     from attachments a left join scan_drafts d on d.file_id=a.id where a.entity='invoice' and a.entity_id=0 and not a.deleted order by a.id limit 500`);
  return rows.map((r) => ({ id: r.id, name: r.file_name, mime: r.mime, size: r.size, at: r.at, by: r.uploaded_by, draft: r.data }));
}

/** Пази състоянието на незаписан документ, за да остане в списъка и след презареждане. */
export async function saveDraft(id: number, d: Draft): Promise<void> {
  await requireRole("accountant");
  if (!Number.isInteger(id) || id <= 0) return;
  const json = JSON.stringify(d);
  if (json.length > 200_000) return;
  const pg = await db();
  await ensureAttachments(pg);
  await pg.query("insert into scan_drafts (file_id, data) select $1, $2::jsonb where exists (select 1 from attachments where id=$1 and entity='invoice' and entity_id=0) on conflict (file_id) do update set data=excluded.data, updated_at=now()", [id, json]);
}

/** Маха незаписани документи от списъка (само такива, които не са вързани с нищо). */
export async function dropScans(ids: number[]): Promise<void> {
  await requireRole("accountant");
  const list = ids.map(Number).filter((x) => Number.isInteger(x) && x > 0);
  if (!list.length) return;
  const pg = await db();
  await ensureAttachments(pg);
  await pg.query("update attachments set deleted=true where entity='invoice' and entity_id=0 and id = any($1::int[])", [list]);
  await pg.query("delete from scan_drafts where file_id = any($1::int[])", [list]);
}

export type KnownPage = { state: "saved" | "pending"; label: string; href: string };

/** Кои от тези страници (по отпечатък) вече са качени: записани към документ или чакащи в списъка. */
export async function knownPages(fps: string[]): Promise<Record<string, KnownPage>> {
  await requireRole("accountant");
  const list = [...new Set(fps.filter((x) => /^[0-9a-f]{32}$/.test(x)))].slice(0, 2000);
  if (!list.length) return {};
  const pg = await db();
  await ensureAttachments(pg);
  // по-старите файлове още нямат отпечатък: смята се веднъж от самия файл
  const { fingerprints } = await import("./scan");
  const { companyDir, filesDir } = await import("./attachments");
  const dir = filesDir(await companyDir());
  for (const a of (await pg.query<{ id: number; stored: string; mime: string }>("select id, stored, mime from attachments where fp is null and not deleted and (entity='invoice' or entity='fiscal') order by id desc limit 300")).rows) {
    let fp: string[] = [];
    try { fp = await fingerprints(fs.readFileSync(path.join(dir, path.basename(a.stored))), a.mime); } catch { /* файлът липсва */ }
    await pg.query("update attachments set fp=$2 where id=$1", [a.id, fp]);
  }
  const { rows } = await pg.query<{ id: number; entity: string; entity_id: number; fp: string[]; draft: boolean; number: string | null; doc_type: string | null; party: string | null; device: string | null }>(
    `select a.id, a.entity, a.entity_id, a.fp, d.file_id is not null draft, i.number, i.doc_type, p.name party, f.device
     from attachments a
     left join scan_drafts d on d.file_id=a.id
     left join invoices i on a.entity='invoice' and a.entity_id>0 and i.id=a.entity_id
     left join parties p on p.id=i.party_id
     left join fiscal_reports f on a.entity='fiscal' and f.id=a.entity_id
     where not a.deleted and a.fp && $1::text[] order by a.id`, [list]).catch(async () => pg.query<{ id: number; entity: string; entity_id: number; fp: string[]; draft: boolean; number: string | null; doc_type: string | null; party: string | null; device: string | null }>(
    `select a.id, a.entity, a.entity_id, a.fp, d.file_id is not null draft, i.number, i.doc_type, p.name party, null::text device
     from attachments a left join scan_drafts d on d.file_id=a.id
     left join invoices i on a.entity='invoice' and a.entity_id>0 and i.id=a.entity_id left join parties p on p.id=i.party_id
     where not a.deleted and a.fp && $1::text[] order by a.id`, [list]));
  const out: Record<string, KnownPage> = {};
  const what = { credit: "Кредитно известие", debit: "Дебитно известие" } as Record<string, string>;
  for (const r of rows) {
    const saved = r.entity_id > 0;
    // цял многостраничен файл, който никога не е бил разчетен, не значи, че страниците му са прегледани
    if (!saved && !(r.draft || r.fp.length === 1)) continue;
    const k: KnownPage = saved
      ? r.entity === "fiscal"
        ? { state: "saved", label: `Отчет от касов апарат ${r.device ?? ""}`.trim(), href: `/vat/fiscal/${r.entity_id}` }
        : { state: "saved", label: `${what[r.doc_type ?? ""] ?? "Фактура"} № ${r.number ?? r.entity_id}${r.party ? ` от ${r.party}` : ""}`, href: `/invoices/${r.entity_id}` }
      : { state: "pending", label: "Вече е в списъка за преглед", href: "" };
    for (const f of r.fp) if (list.includes(f) && (!out[f] || (out[f].state === "pending" && saved))) out[f] = k;
  }
  return out;
}
