// Проверки на български идентификатори. Връщат текст на грешката или null.

/** ЕИК по БУЛСТАТ: 9 цифри (или 13 за клон) с контролна цифра. */
export function checkEik(raw: string): string | null {
  const v = raw.replace(/\s/g, "");
  if (!v) return null;
  if (!/^\d{9}(\d{4})?$/.test(v)) return "ЕИК трябва да е 9 или 13 цифри.";
  const d = v.split("").map(Number);
  const c9 = (() => {
    let s = 0; for (let i = 0; i < 8; i++) s += d[i] * (i + 1);
    let r = s % 11;
    if (r === 10) { s = 0; for (let i = 0; i < 8; i++) s += d[i] * (i + 3); r = s % 11; if (r === 10) r = 0; }
    return r;
  })();
  if (c9 !== d[8]) return "ЕИК е невалиден: контролната цифра не съвпада. Проверете за грешно въведена цифра.";
  if (v.length === 13) {
    const w1 = [2, 7, 3, 5], w2 = [4, 9, 5, 7];
    let s = 0; for (let i = 0; i < 4; i++) s += d[8 + i] * w1[i];
    let r = s % 11;
    if (r === 10) { s = 0; for (let i = 0; i < 4; i++) s += d[8 + i] * w2[i]; r = s % 11; if (r === 10) r = 0; }
    if (r !== d[12]) return "13-цифреният ЕИК е невалиден: контролната цифра не съвпада.";
  }
  return null;
}

/** ЕГН: 10 цифри, валидна дата на раждане и контролна цифра. */
export function checkEgn(raw: string): string | null {
  const v = raw.replace(/\s/g, "");
  if (!/^\d{10}$/.test(v)) return "ЕГН трябва да е 10 цифри.";
  const d = v.split("").map(Number);
  let y = d[0] * 10 + d[1], m = d[2] * 10 + d[3];
  const day = d[4] * 10 + d[5];
  if (m > 40) { m -= 40; y += 2000; } else if (m > 20) { m -= 20; y += 1800; } else y += 1900;
  const dt = new Date(Date.UTC(y, m - 1, day));
  if (m < 1 || m > 12 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== day) return "ЕГН е невалидно: първите 6 цифри не са дата на раждане.";
  const w = [2, 4, 8, 5, 10, 9, 7, 3, 6];
  const r = (w.reduce((s, x, i) => s + x * d[i], 0) % 11) % 10;
  if (r !== d[9]) return "ЕГН е невалидно: контролната цифра не съвпада. Проверете за грешно въведена цифра.";
  return null;
}

/** IBAN от всяка държава: формат, дължина за държавата (ако е известна) и контролни цифри по модул 97. */
// Дължини на IBAN по държави (ЕС, ЕИП и най-честите други)
const IBAN_LEN: Record<string, number> = { AD: 24, AE: 23, AL: 28, AT: 20, BA: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27,
  GB: 22, GE: 22, GI: 23, GR: 27, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MT: 31, NL: 18, NO: 15,
  PL: 28, PT: 25, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TR: 26, UA: 29, XK: 20 };
export function checkIban(raw: string): string | null {
  const v = raw.replace(/\s/g, "").toUpperCase();
  if (!v) return null;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return "IBAN е в грешен формат: започва с код на държавата и две цифри, напр. BG80… или LT12…";
  const len = IBAN_LEN[v.slice(0, 2)];
  if (len && v.length !== len) return `IBAN от ${v.slice(0, 2)} е ${len} знака, а въведеният е ${v.length}.`;
  const r = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let mod = 0; for (const ch of r) mod = (mod * 10 + Number(ch)) % 97;
  return mod === 1 ? null : "IBAN е невалиден: контролните цифри не съвпадат.";
}

/** ДДС номер: BG + ЕИК (9 или 10 цифри за физически лица), за ЕС само формат. */
export function checkVatNo(raw: string, eik?: string): string | null {
  const v = raw.replace(/\s/g, "").toUpperCase();
  if (!v) return null;
  if (!/^[A-Z]{2}[0-9A-Z]{2,13}$/.test(v)) return "ДДС номерът трябва да започва с код на държавата, напр. BG123456789.";
  if (v.startsWith("BG")) {
    const n = v.slice(2);
    if (!/^\d{9,10}$/.test(n)) return "Българският ДДС номер е BG и 9 или 10 цифри.";
    if (n.length === 9 && checkEik(n)) return "ДДС номерът не съответства на валиден ЕИК.";
    if (eik && n.length === 9 && eik.replace(/\D/g, "") && n !== eik.replace(/\D/g, "").slice(0, 9)) return "ДДС номерът не съвпада с ЕИК-а.";
  }
  return null;
}
