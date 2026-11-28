// Общи помощни функции за файловете към НАП и НОИ: windows-1251, ZIP без компресия, форматиране.

const CP1251_EXTRA: Record<string, number> = {
  "Ђ": 0x80, "Ѓ": 0x81, "‚": 0x82, "ѓ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "€": 0x88, "‰": 0x89, "Љ": 0x8a, "‹": 0x8b, "Њ": 0x8c, "Ќ": 0x8d, "Ћ": 0x8e, "Џ": 0x8f,
  "ђ": 0x90, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "љ": 0x9a, "›": 0x9b, "њ": 0x9c, "ќ": 0x9d, "ћ": 0x9e, "џ": 0x9f,
  " ": 0xa0, "Ў": 0xa1, "ў": 0xa2, "Ј": 0xa3, "¤": 0xa4, "Ґ": 0xa5, "¦": 0xa6, "§": 0xa7, "Ё": 0xa8, "©": 0xa9, "Є": 0xaa, "«": 0xab, "¬": 0xac, "­": 0xad, "®": 0xae, "Ї": 0xaf,
  "°": 0xb0, "±": 0xb1, "І": 0xb2, "і": 0xb3, "ґ": 0xb4, "µ": 0xb5, "¶": 0xb6, "·": 0xb7, "ё": 0xb8, "№": 0xb9, "є": 0xba, "»": 0xbb, "ј": 0xbc, "Ѕ": 0xbd, "ѕ": 0xbe, "ї": 0xbf,
};

/** Кодира текст в windows-1251. Непознатите знаци стават „?“. */
export function cp1251(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) out[i] = c;
    else if (c >= 0x410 && c <= 0x44f) out[i] = c - 0x410 + 0xc0;
    else out[i] = CP1251_EXTRA[s[i]] ?? 0x3f;
  }
  return out;
}

/** Заменя знаците, които не съществуват в windows-1251 (за да се пази фиксираната ширина). */
export const cp1251Safe = (s: string) => s.replace(/[^\x00-\x7fА-я]/g, (ch) => (ch in CP1251_EXTRA ? ch : "?"));

// ---------- ZIP (store, без компресия) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- форматиране ----------
/** Центове -> "1234.56" (без водещи нули, с минус при нужда). */
export const amt = (c: number) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
export const ddmmyyyy = (iso: string, sep = "/") => (iso ? iso.slice(0, 10).split("-").reverse().join(sep) : "");

/** Отговор за изтегляне на файл. */
export function download(data: Uint8Array | string, name: string, type = "text/plain; charset=windows-1251") {
  const body = typeof data === "string" ? cp1251(data) : data;
  return new Response(body as unknown as BodyInit, { headers: { "content-type": type, "content-disposition": `attachment; filename="${name}"` } });
}
