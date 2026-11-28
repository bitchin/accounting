import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

// Криптиране на архивите: AES-256-GCM с ключ от паролата в BACKUP_KEY (scrypt).
// Формат: "ACCENC1" | salt(16) | iv(12) | tag(16) | данни
const MAGIC = Buffer.from("ACCENC1");
export const backupKey = () => process.env.BACKUP_KEY || "";
export const isEncrypted = (b: Buffer) => b.subarray(0, MAGIC.length).equals(MAGIC);

export function encrypt(data: Buffer, pass = backupKey()): Buffer {
  if (!pass) return data;
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(pass, salt, 32);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]);
}

export function decrypt(data: Buffer, pass = backupKey()): Buffer {
  if (!isEncrypted(data)) return data;
  if (!pass) throw new Error("Архивът е криптиран. Задайте BACKUP_KEY със същата парола.");
  let o = MAGIC.length;
  const salt = data.subarray(o, (o += 16)), iv = data.subarray(o, (o += 12)), tag = data.subarray(o, (o += 16));
  const d = createDecipheriv("aes-256-gcm", scryptSync(pass, salt, 32), iv);
  d.setAuthTag(tag);
  try { return Buffer.concat([d.update(data.subarray(o)), d.final()]); }
  catch { throw new Error("Грешна парола за архива (BACKUP_KEY) или повреден файл."); }
}
