// Разчитане на банково извлечение (CSV, MT940, camt.053). Работи и в браузъра, и на сървъра.
export type StatementLine = { date: string; direction: "in" | "out"; amount: number; counterparty: string; description: string; iban: string };

const norm = (s: string) => s.toLowerCase().replace(/["']/g, "").trim();

function splitRow(line: string, sep: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === sep && !q) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function toCents(v: string): number | null {
  let s = v.replace(/[\s ]|EUR|BGN|лв\.?/gi, "");
  if (!s) return null;
  // 1.234,56 -> 1234.56 ; 1,234.56 -> 1234.56 ; 1234,56 -> 1234.56
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

function toDate(v: string): string | null {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

const COLS = {
  date: ["дата", "дата на операция", "дата на вальор", "вальор", "date", "booking date", "value date"],
  amount: ["сума", "amount", "сума eur"],
  debit: ["дебит", "debit", "теглене", "изходящ", "плащане"],
  credit: ["кредит", "credit", "постъпление", "входящ"],
  dc: ["д/к", "дт/кт", "тип", "вид", "d/c", "type"],
  party: ["контрагент", "наредител/получател", "наредител / получател", "получател/наредител", "наредител", "получател", "counterparty", "name", "име"],
  iban: ["iban на контрагента", "сметка на контрагента", "iban", "сметка", "account"],
  desc: ["основание", "описание", "основание за плащане", "детайли", "пояснение", "description", "details", "reference"],
};

function findCol(headers: string[], keys: string[]): number {
  for (const k of keys) { const i = headers.indexOf(k); if (i >= 0) return i; }
  for (const k of keys) { const i = headers.findIndex((h) => h.startsWith(k)); if (i >= 0) return i; }
  return -1;
}

const IBAN_RE = /\b([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b/;

/** SWIFT MT940: :20: … :25: сметка, :60F: начално салдо, :61: движение, :86: описание (структурирано с ?20–?33 или свободен текст). */
export function parseMt940(text: string): StatementLine[] {
  const out: StatementLine[] = [];
  // слепваме продълженията на редовете към тага им
  const tags: [string, string][] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const m = raw.match(/^:(\d{2}[A-Z]?):(.*)$/);
    if (m) tags.push([m[1], m[2]]);
    else if (tags.length && raw.trim() && !/^-}?$/.test(raw.trim()) && !raw.startsWith("{")) tags[tags.length - 1][1] += "\n" + raw;
  }
  let cur: StatementLine | null = null;
  const flush = () => { if (cur && cur.amount > 0) out.push(cur); cur = null; };
  for (const [tag, val] of tags) {
    if (tag === "61") {
      flush();
      const m = val.replace(/\n/g, "").match(/^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])[A-Z]?(\d+(?:,\d*)?)/);
      if (!m) continue;
      const amount = Math.round(parseFloat(m[6].replace(",", ".")) * 100);
      const credit = m[5] === "C" || m[5] === "RD";
      const rest = val.slice(m[0].length).replace(/^N?[A-Z0-9]{3}/, "");
      cur = { date: `20${m[1]}-${m[2]}-${m[3]}`, direction: credit ? "in" : "out", amount, counterparty: "", description: rest.split("//")[0].replace(/\n/g, " ").trim(), iban: "" };
    } else if (tag === "86" && cur) {
      const v = val.replace(/\n/g, "");
      if (/\?\d{2}/.test(v)) {
        const f: Record<string, string> = {};
        for (const m of v.matchAll(/\?(\d{2})([^?]*)/g)) f[m[1]] = (f[m[1]] ?? "") + m[2];
        const desc = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "60", "61", "62", "63"].map((k) => f[k] ?? "").join("").trim();
        cur.description = desc || cur.description;
        cur.counterparty = ((f["32"] ?? "") + (f["33"] ?? "")).trim();
        cur.iban = (f["31"] ?? f["38"] ?? "").trim();
      } else {
        cur.description = val.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
        const ib = cur.description.match(IBAN_RE); if (ib) cur.iban = ib[1];
        // някои български банки пишат „/NAME/“ или „Наредител:“
        const nm = cur.description.match(/(?:\/NAME\/|Наредител:|Получател:|Контрагент:)\s*([^/;]+)/i); if (nm) cur.counterparty = nm[1].replace(IBAN_RE, "").trim();
      }
    }
  }
  flush();
  return out;
}

/** ISO 20022 camt.053 (XML извлечение). */
export function parseCamt053(xml: string): StatementLine[] {
  const x = xml.replace(/<(\/?)[A-Za-z0-9_]+:/g, "<$1");
  const get = (s: string, path: string[]): string => {
    let cur = s;
    for (const tag of path) { const m = cur.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`)); if (!m) return ""; cur = m[1]; }
    return cur.trim();
  };
  const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const out: StatementLine[] = [];
  for (const m of x.matchAll(/<Ntry>([\s\S]*?)<\/Ntry>/g)) {
    const e = m[1];
    const amount = Math.round(parseFloat(get(e, ["Amt"])) * 100);
    const credit = get(e, ["CdtDbtInd"]) === "CRDT";
    const date = (get(e, ["BookgDt", "Dt"]) || get(e, ["BookgDt", "DtTm"]) || get(e, ["ValDt", "Dt"])).slice(0, 10);
    const rp = get(e, ["RltdPties"]);
    const who = credit ? "Dbtr" : "Cdtr";
    // някои банки (myPOS) пишат получателя на изходящ превод като Dbtr: ако няма другата страна, взимаме тази
    const party = get(rp, [who, "Nm"]) || get(rp, [who, "Pty", "Nm"]) || (!credit ? get(rp, ["Dbtr", "Nm"]) : "");
    const iban = get(rp, [`${who}Acct`, "Id", "IBAN"]);
    const ustrd = [...e.matchAll(/<Ustrd>([\s\S]*?)<\/Ustrd>/g)].map((u) => u[1].trim()).join(" ") || get(e, ["AddtlNtryInf"]) || get(e, ["AddtlTxInf"]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(amount > 0)) continue;
    out.push({ date, direction: credit ? "in" : "out", amount, counterparty: unesc(party), description: unesc(ustrd), iban });
  }
  return out;
}

export function parseStatement(text: string): { lines: StatementLine[]; error?: string } {
  const t0 = text.replace(/^\uFEFF/, "");
  if (/<(\w+:)?(BkToCstmrStmt|Document)[\s>]/.test(t0) && /<(\w+:)?Ntry>/.test(t0)) {
    const lines = parseCamt053(t0);
    return lines.length ? { lines } : { lines, error: "Файлът е camt.053, но в него няма движения." };
  }
  if (/^:20:/m.test(t0) && /^:61:/m.test(t0)) {
    const lines = parseMt940(t0);
    return lines.length ? { lines } : { lines, error: "Файлът е MT940, но не успях да прочета движенията." };
  }
  const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((r) => r.trim());
  if (rows.length < 2) return { lines: [], error: "Файлът е празен или не е таблица." };
  const sep = [";", "\t", ","].map((s) => [s, rows[0].split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  // Заглавният ред може да не е първият (някои банки слагат данни за сметката отгоре)
  const hi = rows.findIndex((r) => { const h = splitRow(r, sep).map(norm); return findCol(h, COLS.date) >= 0 && (findCol(h, COLS.amount) >= 0 || findCol(h, COLS.debit) >= 0); });
  if (hi < 0) return { lines: [], error: "Не открих колони „Дата“ и „Сума“ (или „Дебит“/„Кредит“). Изтеглете извлечението от банката като CSV." };
  const h = splitRow(rows[hi], sep).map(norm);
  const c = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, findCol(h, v)])) as Record<keyof typeof COLS, number>;
  const lines: StatementLine[] = [];
  for (const r of rows.slice(hi + 1)) {
    const f = splitRow(r, sep);
    const date = toDate(f[c.date] ?? "");
    if (!date) continue;
    let amount = 0, direction: "in" | "out" = "in";
    if (c.debit >= 0 || c.credit >= 0) {
      const d = c.debit >= 0 ? toCents(f[c.debit] ?? "") ?? 0 : 0, k = c.credit >= 0 ? toCents(f[c.credit] ?? "") ?? 0 : 0;
      if (Math.abs(d) > 0) { amount = Math.abs(d); direction = "out"; } else { amount = Math.abs(k); direction = "in"; }
    } else {
      const a = toCents(f[c.amount] ?? "") ?? 0;
      const dc = c.dc >= 0 ? norm(f[c.dc] ?? "") : "";
      direction = a < 0 || /^(д|d|дт|debit|дебит)/.test(dc) ? "out" : "in";
      amount = Math.abs(a);
    }
    if (!amount) continue;
    lines.push({ date, direction, amount, counterparty: c.party >= 0 ? f[c.party] ?? "" : "", description: c.desc >= 0 ? f[c.desc] ?? "" : "", iban: c.iban >= 0 ? f[c.iban] ?? "" : "" });
  }
  if (!lines.length) return { lines, error: "Не открих нито едно плащане във файла." };
  return { lines };
}

/** Чете файла като UTF-8, а ако не стане, като Windows-1251 (както го дават много български банки). */
export function decodeBytes(buf: ArrayBuffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch { return new TextDecoder("windows-1251").decode(buf); }
}
