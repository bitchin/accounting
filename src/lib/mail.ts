import "server-only";
// Изпращане на имейли през SMTP. Настройва се с променливи на средата:
// SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_SECURE=1 за порт 465.

import { mailSettings } from "./mail-settings";

export const mailConfigured = () => { const c = mailSettings(); return !!c.host && !!c.from && (!c.user || !!c.pass); };

export type MailAttachment = { filename: string; content: Buffer | string; contentType?: string };
async function transport() {
  const c = mailSettings();
  if (!c.host || !c.from || (c.user && !c.pass)) throw new Error("Изпращането на имейли не е настроено напълно.");
  const nm = await import("nodemailer");
  return { c, tr: nm.createTransport({ host: c.host, port: c.port, secure: c.secure, requireTLS: !c.secure && !c.ignoreTLS, ignoreTLS: !!c.ignoreTLS,
    auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 }) };
}
export async function verifyMail() { const { tr } = await transport(); try { await tr.verify(); } finally { tr.close(); } }
export async function sendMail(msg: { to: string; subject: string; html: string; text: string; attachments?: MailAttachment[] }) {
  const { c, tr } = await transport();
  try { await tr.sendMail({ from: c.from, ...msg }); } finally { tr.close(); }
}
