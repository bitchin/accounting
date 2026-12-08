"use server";
// Отчети от касов апарат: запис от формата, бърз запис от „Документи за месеца“ и изтриване.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db, unpost, vatLocked } from "./db";
import { ensureAttachments } from "./attachments";
import { FISCAL_GROUPS, zeroGroups, type FiscalAmounts } from "./fiscal";
import { dropFiscalPayments, fiscalInvoiceChoices, writeFiscal, type FiscalInput } from "./fiscal-db";
import { vatMonthHref } from "./places";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round((parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) || 0) * 100);
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function fromForm(fd: FormData): FiscalInput {
  const g = (p: string) => { const o = zeroGroups(); for (const x of FISCAL_GROUPS) o[x.key] = cents(fd.get(`${p}_${x.key}`)); return o; };
  const amounts: FiscalAmounts = { turnover: g("t"), vat: g("v"), sTurnover: g("st"), sVat: g("sv"), invoicedBase: cents(fd.get("inv_base")), invoicedVat: cents(fd.get("inv_vat")), card: cents(fd.get("card")), platform: cents(fd.get("platform")), platformManual: String(fd.get("platform") ?? "").trim() !== "",
    // списък с фактури (дори празен): сумите се смятат от тях
    ...(fd.get("inv_list") ? { invoiceIds: fd.getAll("inv_ids").map(Number).filter(Boolean) } : {}) };
  return { device: str(fd.get("device")), fm: str(fd.get("fm")), dateFrom: str(fd.get("date_from")), dateTo: str(fd.get("date_to")),
    firstBlock: str(fd.get("first_block")), lastBlock: str(fd.get("last_block")), amounts, account: str(fd.get("account")), note: str(fd.get("note")) };
}

export async function saveFiscalReport(fd: FormData) {
  const who = await requireRole("accountant");
  const id = Number(fd.get("id")) || 0, url = id ? `/vat/fiscal/${id}` : "/vat/fiscal";
  const pg = await db();
  let rid = id;
  try { await pg.transaction(async (t) => { rid = await writeFiscal(t, id || null, fromForm(fd), who.user.username); }); }
  catch (e) { back(url, msg(e)); }
  revalidatePath("/", "layout");
  redirect(`/vat/fiscal/${rid}?saved=1`);
}

/** От „Документи за месеца“: разчетеният отчет се записва направо, а снимката/PDF-ът се прикача към него. */
export async function quickSaveFiscal(v: FiscalInput, scanFile?: number): Promise<{ ok: true; id: number } | { ok: false; err: string }> {
  const who = await requireRole("accountant");
  const pg = await db();
  let id = 0;
  try {
    await pg.transaction(async (t) => {
      // фактурите в периода, отбелязани като платени в брой или с карта, са минали и през касата
      const pre = v.amounts.invoiceIds ?? (await fiscalInvoiceChoices(t, v.dateFrom, v.dateTo)).filter((i) => !i.no_receipt).map((i) => i.id);
      id = await writeFiscal(t, null, { ...v, amounts: { ...v.amounts, invoiceIds: pre } }, who.user.username);
      if (scanFile) { await ensureAttachments(t); await t.query("update attachments set entity='fiscal', entity_id=$2 where id=$1 and entity='invoice' and entity_id=0", [scanFile, id]); }
    });
  } catch (e) { return { ok: false, err: msg(e) }; }
  revalidatePath("/", "layout");
  return { ok: true, id };
}

export async function deleteFiscalReport(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  try {
    await pg.transaction(async (t) => {
      const r = (await t.query<{ date_to: string }>("select date_to::text from fiscal_reports where id=$1", [id])).rows[0];
      if (!r) return;
      if (await vatLocked(t, r.date_to)) throw new Error(`ДДС месецът на отчета е приключен. Отворете го отново от раздел [ДДС](${vatMonthHref(r.date_to)}), ако наистина трябва.`);
      await unpost(t, "fiscal", id);
      await dropFiscalPayments(t, id);
      await t.query("delete from fiscal_reports where id=$1", [id]);
      await audit(t, "delete", "fiscal", id, {});
    });
  } catch (e) { back(`/vat/fiscal/${id}`, msg(e)); }
  revalidatePath("/", "layout");
  redirect("/vat/fiscal?deleted=1");
}
