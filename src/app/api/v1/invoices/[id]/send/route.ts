import type { NextRequest } from "next/server";
import { json, readJson, withApi } from "@/lib/api-http";
import { ApiError, invoiceJson } from "@/lib/api-invoices";
import { buildEinvoice } from "@/lib/einvoice-db";
import { mailConfigured, sendMail } from "@/lib/mail";
import { audit } from "@/lib/db";
import { invoiceEmail } from "@/lib/invoice-email";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Изпраща е-фактурата (XML) по имейл. Тяло: {"to": "имейл"} (по подразбиране имейлът на клиента). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  return withApi(req, "write", async (c) => {
    if (!mailConfigured()) throw new ApiError(503, "mail_not_configured", "Изпращането на имейли не е настроено на сървъра (SMTP).");
    const b = (readJson(c) ?? {}) as { to?: unknown };
    let e;
    try { e = await buildEinvoice(c.pg, id); } catch (err) { throw new ApiError(404, "not_found", (err as Error).message); }
    const to = (typeof b.to === "string" ? b.to.trim() : "") || e.email || "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new ApiError(422, "validation", "Посочете имейл (to) или запишете имейл на клиента.", "to");
    const errs = e.issues.filter((i) => i.level === "error");
    if (errs.length) throw new ApiError(422, "einvoice_invalid", `Е-фактурата има грешки: ${errs.map((x) => x.msg).join(" ")}`);
    const name = (await c.pg.query<{ name: string }>("select name from settings where id=1")).rows[0]?.name ?? "";
    await sendMail({ to, ...invoiceEmail(name, e.number, false), attachments: [{ filename: e.filename, content: e.xml, contentType: "application/xml" }] });
    await c.pg.query("update invoices set einv_sent_at=now(), einv_sent_to=$2 where id=$1", [id, to]);
    await audit(c.pg, "send", "einvoice", id, { to, source: c.source });
    return json(await invoiceJson(c.pg, id));
  });
}
