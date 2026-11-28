import "server-only";
import crypto from "node:crypto";

// Двуфакторен вход: еднократни кодове по RFC 6238 (TOTP), както в Google Authenticator, Microsoft Authenticator, 1Password.
// 6 цифри, сменят се на 30 секунди, SHA-1. Без външни пакети.
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHA[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    value = (value << 5) | ALPHA.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** Нов таен ключ (160 бита), в base32 за въвеждане в приложението. */
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

const STEP = 30;
export const totpStep = (ms = Date.now()) => Math.floor(ms / 1000 / STEP);

export function totpAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/**
 * Проверка на код: приема текущия и съседните 30 секунди (часовникът на телефона може да избързва).
 * Връща стъпката на кода (за да не може същият код да се ползва втори път) или null.
 */
export function verifyTotp(secret: string, code: string, lastStep = -1): number | null {
  const c = code.replace(/\D/g, "");
  if (c.length !== 6) return null;
  const now = totpStep();
  for (const s of [now - 1, now, now + 1]) {
    if (s <= lastStep) continue;
    const a = Buffer.from(totpAt(secret, s)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return null;
}

/** Връзка otpauth:// — на телефон отваря приложението за кодове направо. */
export function otpauthUrl(secret: string, account: string, issuer = "Счетоводство") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Ключът на групи по 4 знака, за по-лесно преписване. */
export const groupSecret = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();
