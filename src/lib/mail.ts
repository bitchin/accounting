import "server-only";
// Изпращане на имейли през SMTP. Настройва се с променливи на средата:
// SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_SECURE=1 за порт 465.

export const mailConfigured = () => !!process.env.SMTP_HOST;

export type MailAttachment = { filename: string; content: Buffer | string; contentType?: string };
export async function sendMail(msg: { to: string; subject: string; html: string; text: string; attachments?: MailAttachment[] }) {
  if (!mailConfigured()) throw new Error("Изпращането на имейли не е настроено (SMTP_HOST).");
  let nm: typeof import("nodemailer");
  try { nm = await import("nodemailer"); } catch { throw new Error("Липсва пакетът nodemailer. Изпълнете npm install."); }
  const port = Number(process.env.SMTP_PORT) || 587;
  const tr = nm.createTransport({
    host: process.env.SMTP_HOST, port, secure: process.env.SMTP_SECURE === "1" || port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await tr.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, ...msg });
}
