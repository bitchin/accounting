"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { buildEinvoice, ensureEinvoice, importParsed, inboxAdd, inboxGet } from "./einvoice-db";
import { readEinvoiceFile } from "./einvoice-read";
import { mailConfigured, sendMail } from "./mail";
import { renderPdf } from "./pdf";
import { userMessage } from "./user-error";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => userMessage((e as { digest?: string })?.digest) ?? (e instanceof Error ? e.message : String(e));
const isRedirect = (e: unknown) => String((e as { digest?: string })?.digest ?? "").startsWith("NEXT_REDIRECT");

/** Качване на един или няколко файла (XML или PDF с вграден XML) в „Получени е-фактури“. */
export async function uploadEinvoices(fd: FormData) {
  await requireRole("accountant");
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) back("/einvoices?tab=in", "Изберете поне един файл.");
  const pg = await db();
  const ids: number[] = [], errors: string[] = [];
  let dup = 0;
  for (const f of files.slice(0, 50)) {
    if (f.size > 10_000_000) { errors.push(`${f.name}: файлът е над 10 MB.`); continue; }
    try {
      const r = readEinvoiceFile(f.name, new Uint8Array(await f.arrayBuffer()));
      const a = await inboxAdd(pg, { source: r.source === "PDF" ? "качен PDF" : "качен XML", filename: f.name, xml: r.xml });
      ids.push(a.id); if (a.duplicate) dup++;
    } catch (e) { errors.push(`${f.name}: ${msg(e)}`); }
  }
  revalidatePath("/einvoices");
  if (ids.length === 1 && !errors.length) redirect(`/einvoices/in/${ids[0]}${dup ? "?dup=1" : ""}`);
  const note = [ids.length ? `Получени: ${ids.length}${dup ? ` (от тях ${dup} вече бяха качени)` : ""}.` : "", ...errors].filter(Boolean).join(" ");
  redirect(`/einvoices?tab=in&${errors.length ? "err" : "msg"}=${encodeURIComponent(note)}`);
}

/** Записва получената е-фактура като покупка. */
export async function importInboxItem(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const url = `/einvoices/in/${id}`;
  const pg = await db();
  const item = await inboxGet(pg, id);
  if (!item) back("/einvoices?tab=in", "Няма такъв файл.");
  if (item!.status === "imported" && item!.invoice_id) redirect(`/invoices/${item!.invoice_id}`);
  let invoiceId = 0;
  try {
    invoiceId = await pg.transaction((t) => importParsed(t, item!.parsed, {
      category: str(fd.get("category")) || "other", rc: (["vop", "services", "none"].includes(str(fd.get("rc_type"))) ? str(fd.get("rc_type")) : "auto") as "auto",
      date: str(fd.get("date")) || undefined, source: `е-фактура (${item!.source})`, inboxId: id,
    }));
  } catch (e) { if (isRedirect(e)) throw e; back(url, msg(e)); }
  revalidatePath("/", "layout");
  redirect(`/invoices/${invoiceId}?saved=new`);
}

export async function rejectInboxItem(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const reason = str(fd.get("reason")) || "Отказана";
  const pg = await db();
  await ensureEinvoice(pg);
  await pg.query("update einvoice_inbox set status='rejected', note=$2 where id=$1 and status<>'imported'", [id, reason]);
  await audit(pg, "reject", "einvoice", id, { reason });
  revalidatePath("/einvoices");
  redirect(`/einvoices/in/${id}?saved=1`);
}

export async function reopenInboxItem(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureEinvoice(pg);
  await pg.query("update einvoice_inbox set status='new', note=null where id=$1 and status='rejected'", [id]);
  revalidatePath("/einvoices");
  redirect(`/einvoices/in/${id}`);
}

/** Изтрива получен файл, който още не е записан като покупка. */
export async function deleteInboxItem(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureEinvoice(pg);
  const r = await pg.query("delete from einvoice_inbox where id=$1 and status<>'imported' returning id", [id]);
  if (!r.rows.length) back(`/einvoices/in/${id}`, "Файлът е записан като покупка. Изтрийте първо покупката, ако е въведена по грешка.");
  await audit(pg, "delete", "einvoice", id);
  revalidatePath("/einvoices");
  redirect("/einvoices?tab=in&msg=" + encodeURIComponent("Файлът е изтрит."));
}

/** Изпраща е-фактурата (XML с вграден PDF и отделно PDF) по имейл до клиента. */
export async function sendEinvoice(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const url = str(fd.get("back")) || `/invoices/${id}`;
  const to = str(fd.get("to")).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) back(url, "Въведете валиден имейл на клиента.");
  if (!mailConfigured()) back(url, "Изпращането на имейли не е настроено. Изтеглете XML файла и го изпратете сами, или настройте SMTP (вижте README).");
  const pg = await db();
  await ensureEinvoice(pg);
  let pdf: Uint8Array | null = null;
  try {
    const ck = (await cookies()).getAll().map(({ name, value }) => ({ name, value }));
    pdf = await renderPdf(`http://127.0.0.1:${process.env.PORT || "3000"}`, `/invoices/${id}/print`, ck);
  } catch { pdf = null; }
  try {
    const e = await buildEinvoice(pg, id, { pdf });
    const errs = e.issues.filter((i) => i.level === "error");
    if (errs.length && fd.get("force") !== "on") back(url, `Е-фактурата има ${errs.length} ${errs.length === 1 ? "грешка" : "грешки"}: ${errs[0].msg} Поправете фактурата или данните на клиента и опитайте пак.`);
    const c = (await pg.query<{ name: string }>("select name from settings where id=1")).rows[0];
    const text = `Здравейте,\n\nизпращаме Ви електронна фактура № ${e.number} от ${c.name}.\nПриложен е XML файл по европейския стандарт EN 16931 (UBL), който Вашата счетоводна програма може да прочете директно${pdf ? ", и PDF за преглед" : ""}.\n\nПоздрави,\n${c.name}`;
    await sendMail({
      to, subject: `Фактура № ${e.number} от ${c.name}`, text, html: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"),
      attachments: [{ filename: e.filename, content: e.xml, contentType: "application/xml" }, ...(pdf ? [{ filename: `faktura-${e.number}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" }] : [])],
    });
    await pg.query("update invoices set einv_sent_at=now(), einv_sent_to=$2 where id=$1", [id, to]);
    if (fd.get("save_email") === "on") await pg.query("update parties set email=$2 where id=(select party_id from invoices where id=$1) and coalesce(email,'')=''", [id, to]);
    await audit(pg, "send", "einvoice", id, { to });
  } catch (e) { if (isRedirect(e)) throw e; back(url, `Имейлът не беше изпратен: ${msg(e)}`); }
  revalidatePath("/", "layout");
  redirect(`${url}${url.includes("?") ? "&" : "?"}saved=sent`);
}
