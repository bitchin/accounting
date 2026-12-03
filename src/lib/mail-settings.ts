import "server-only";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./db";
import { secret } from "./auth";
import { decrypt, encrypt } from "./crypto-box";

export type MailSettings = { host: string; port: number; secure: boolean; ignoreTLS?: boolean; user: string; pass: string; from: string };
type Stored = Omit<MailSettings, "pass"> & { encryptedPass: string };
const file = () => path.join(dataDir(), "smtp.json");

function readStored(): Stored | null {
  let text: string;
  try { text = fs.readFileSync(file(), "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  const data = JSON.parse(text) as Stored;
  if (!data || typeof data.host !== "string" || typeof data.encryptedPass !== "string") throw new Error("Настройките на пощата са повредени.");
  return data;
}
export function mailSettings(): MailSettings {
  const f = readStored();
  if (f) return { ...f, pass: f.encryptedPass ? decrypt(Buffer.from(f.encryptedPass, "base64"), secret()).toString("utf8") : "" };
  const port = Number(process.env.SMTP_PORT) || 587;
  return { host: process.env.SMTP_HOST || "", port, secure: process.env.SMTP_SECURE === "1" || port === 465,
    user: process.env.SMTP_USER || "", pass: process.env.SMTP_PASS || "", from: process.env.SMTP_FROM || process.env.SMTP_USER || "" };
}
/** Password is encrypted with the installation secret; blank means keep the current password. */
export function saveMailSettings(next: Omit<MailSettings, "pass">, pass: string) {
  const previous = mailSettings();
  const value: Stored = { ...next, encryptedPass: (pass || previous.pass) ? encrypt(Buffer.from(pass || previous.pass), secret()).toString("base64") : "" };
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file());
}
