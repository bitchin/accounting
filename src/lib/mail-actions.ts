"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentRole } from "./access";
import { mailSettings, saveMailSettings } from "./mail-settings";
import { mailConfigured, sendMail, verifyMail } from "./mail";
import { mailErrorDetails, mailErrorMessage } from "./mail-errors";

async function requireAdmin() { const { user } = await currentRole(); if (!user.admin) throw new Error("Само главният собственик може да настройва общата поща."); }
export async function saveMailAction(fd: FormData) {
  await requireAdmin();
  const get = (key: string) => String(fd.get(key) ?? "").trim();
  const host = get("host"), port = Number(get("port")), user = get("user"), from = get("from"), mode = get("secure"), secure = mode === "ssl", ignoreTLS = mode === "plain";
  if (!["starttls", "ssl", "plain"].includes(mode) || !/^[a-zA-Z0-9.-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from))
    redirect("/settings/mail?err=" + encodeURIComponent("Въведете валидни SMTP сървър, порт и имейл на подателя."));
  saveMailSettings({ host, port, secure, ignoreTLS, user, from }, String(fd.get("pass") ?? ""));
  revalidatePath("/", "layout");
  redirect("/settings/mail?saved=1");
}
export async function verifyMailAction() {
  await requireAdmin();
  try { await verifyMail(); }
  catch (error) { redirect("/settings/mail?err=" + encodeURIComponent(mailErrorMessage(error, mailSettings())) + "&detail=" + encodeURIComponent(mailErrorDetails(error))); }
  redirect("/settings/mail?verified=1");
}

export async function sendTestMailAction(fd: FormData) {
  await requireAdmin();
  const to = String(fd.get("to") ?? "").trim();
  if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(to))
    redirect("/settings/mail?err=" + encodeURIComponent("Въведете един валиден адрес за пробното писмо."));
  if (!mailConfigured()) redirect("/settings/mail?err=" + encodeURIComponent("Първо попълнете и запазете SMTP настройките."));
  try {
    await sendMail({
      to,
      subject: "Пробно писмо от счетоводната система",
      text: "Здравейте,\n\nТова е пробно писмо от счетоводната система. Не съдържа фактура или клиентски данни.\n\nПоздрави",
      html: '<!doctype html><html lang="bg"><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a"><table role="presentation" style="width:100%;max-width:600px;margin:auto;border-collapse:collapse;background:#fff"><tr><td style="padding:28px 32px;border-bottom:4px solid #059669"><h1 style="margin:0;font-size:24px">Пробно писмо</h1></td></tr><tr><td style="padding:28px 32px;font-size:15px;line-height:1.6"><p>Здравейте,</p><p>Това е пробно писмо от счетоводната система. Не съдържа фактура или клиентски данни.</p><p>Поздрави</p></td></tr></table></body></html>',
    });
  } catch (error) {
    redirect("/settings/mail?err=" + encodeURIComponent(mailErrorMessage(error, mailSettings())) + "&detail=" + encodeURIComponent(mailErrorDetails(error)));
  }
  redirect("/settings/mail?test_sent=1");
}
