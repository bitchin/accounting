"use server";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { activeCompanyId, allowedCompanies, audit, dataDir, db, dbFor, listCompanies } from "./db";
import { companyDeadlines } from "./deadlines";
import { mailConfigured, sendMail } from "./mail";
import { NOW } from "./queries";
import { ensureInbox } from "./inbox";
import { hasCompanyRole, safeLocalPath } from "./security-policy";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

/** Превключва към фирма и отваря дадена страница (от общия календар). */
export async function openInCompany(fd: FormData) {
  const id = str(fd.get("id")), href = str(fd.get("href")) || "/";
  if (!(await allowedCompanies()).some((c) => c.id === id)) back("/firm", "Нямате достъп до тази фирма.");
  (await cookies()).set("company", id, { path: "/", maxAge: 365 * 86400, sameSite: "lax" });
  revalidatePath("/", "layout");
  redirect(safeLocalPath(href));
}

/** Напомняне по имейл до фирмата за предстоящите срокове. */
export async function remindCompany(fd: FormData) {
  const { user } = await requireRole("accountant");
  const id = str(fd.get("id"));
  const c = (await allowedCompanies()).find((x) => x.id === id);
  if (!c || !hasCompanyRole(user, id, "accountant")) return back("/firm", "Нямате счетоводни права за тази фирма.");
  if (!mailConfigured()) back("/firm", "Изпращането на имейли не е настроено. Използвайте „Отвори в пощата“.");
  const pg = await dbFor(c.id);
  const email = (await pg.query<{ email: string }>("select email from settings limit 1")).rows[0]?.email;
  if (!email) back("/firm", `Фирма ${c.name} няма имейл в Настройки.`);
  const list = (await companyDeadlines(c, NOW.date, 0, 30)).filter((d) => !d.done);
  if (!list.length) back("/firm", "Няма предстоящи срокове за тази фирма.");
  const text = `Здравейте,\n\nПредстоящи срокове за ${c.name}:\n\n${list.map((d) => `• ${d.date.split("-").reverse().join(".")} – ${d.title}`).join("\n")}\n\nМоля, изпратете документите навреме.\n`;
  try { await sendMail({ to: email, subject: `Срокове за ${c.name}`, text, html: text.replace(/\n/g, "<br>") }); }
  catch (e) { back("/firm", e instanceof Error ? e.message : String(e)); }
  redirect(`/firm?sent=${encodeURIComponent(c.name)}`);
}

// ---------- Входящи документи от клиента ----------
const MAX = 10 * 1024 * 1024;
export async function uploadInbox(fd: FormData) {
  const r = await requireRole("viewer");
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  const note = str(fd.get("note"));
  if (!files.length) back("/inbox", "Изберете файл или снимка.");
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid)!;
  const dir = path.join(c.legacy ? dataDir() : path.join(dataDir(), "companies", cid), "inbox");
  fs.mkdirSync(dir, { recursive: true });
  const pg = await db();
  await ensureInbox(pg);
  for (const f of files) {
    if (f.size > MAX) back("/inbox", `„${f.name}“ е по-голям от 10 MB.`);
    const ext = (path.extname(f.name) || "").toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 6);
    const stored = `${randomUUID()}${ext}`;
    fs.writeFileSync(path.join(dir, stored), Buffer.from(await f.arrayBuffer()));
    await pg.query("insert into inbox_docs (file_name, stored, mime, size, note, uploaded_by) values ($1,$2,$3,$4,$5,$6)", [f.name.slice(0, 200), stored, f.type || "application/octet-stream", f.size, note, r.user.name || r.user.username]);
  }
  await audit(pg, "upload", "inbox", null, { files: files.length });
  revalidatePath("/inbox");
  redirect("/inbox?up=" + files.length);
}

export async function reviewInbox(fd: FormData) {
  const r = await requireRole("accountant");
  const id = Number(fd.get("id")), status = str(fd.get("status")), comment = str(fd.get("comment"));
  if (!["approved", "rejected", "pending"].includes(status)) back("/inbox", "Невалидно действие.");
  if (status === "rejected" && !comment) back("/inbox", "Напишете на клиента защо документът се връща.");
  const pg = await db();
  await ensureInbox(pg);
  await pg.query("update inbox_docs set status=$2, comment=$3, reviewed_by=$4, reviewed_at=now() where id=$1", [id, status, comment || null, r.user.name || r.user.username]);
  revalidatePath("/inbox");
  redirect("/inbox");
}

export async function deleteInbox(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureInbox(pg);
  await pg.query("update inbox_docs set deleted=true where id=$1", [id]);
  revalidatePath("/inbox");
  redirect("/inbox");
}
