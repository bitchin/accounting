// Повтарящи се контрагенти: една фирма, записана няколко пъти (различно изписване, кирилица/латиница, без ЕИК).
// Чисти функции, за да се тестват отделно.
import { canon } from "./match-core.ts";

const FORMS = new Set(["eood", "ood", "ead", "ad", "et", "sd", "kd", "kda", "ltd", "llc", "inc", "gmbh", "ag", "ou", "oy", "ab", "as", "sro", "sas", "sarl", "srl", "spa", "bv", "nv", "sp", "zoo", "z", "o", "co", "company", "limited", "bulgaria", "balgaria", "bg"]);

/** Ключ на името: без правната форма, без интервали и без двойни букви („Гловоап ЕООД“ и „GLOVOAPP EOOD“ дават еднакъв ключ). */
export function partyKey(name: string): string {
  const ws = canon(name).split(" ").filter((w) => w && !FORMS.has(w));
  return ws.join("").replace(/(.)\1+/g, "$1");
}

/** ЕИК само с цифрите; ДДС номерът BG123456789 дава същия ЕИК. */
export function eikOf(eik: string | null | undefined, vat?: string | null): string {
  const e = String(eik ?? "").replace(/\D/g, "");
  if (e) return e;
  const v = String(vat ?? "").toUpperCase().replace(/\s/g, "");
  return /^BG\d{9,10}$/.test(v) ? v.slice(2) : "";
}

export type PRow = { id: number; name: string; eik: string | null; vat_no: string | null; uses?: number };

/**
 * Групи от едни и същи фирми: еднакъв ЕИК, или еднакво име (по ключа), когато ЕИК-ите не си противоречат.
 * Първа в групата е тази, която остава: с ЕИК, с повече документи, най-старата.
 */
export function dupGroups(rows: PRow[]): PRow[][] {
  const parent = new Map<number, number>(rows.map((r) => [r.id, r.id]));
  const find = (x: number): number => { const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const eikOfRoot = new Map<number, string>();
  for (const r of rows) eikOfRoot.set(r.id, eikOf(r.eik, r.vat_no));
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra === rb) return;
    const ea = eikOfRoot.get(ra) ?? "", eb = eikOfRoot.get(rb) ?? "";
    if (ea && eb && ea !== eb) return; // различни ЕИК: различни фирми, дори със същото име
    parent.set(rb, ra);
    if (!ea && eb) eikOfRoot.set(ra, eb);
  };
  const byEik = new Map<string, number>(), byKey = new Map<string, number[]>();
  for (const r of rows) {
    const e = eikOf(r.eik, r.vat_no);
    if (e) { const o = byEik.get(e); if (o) union(o, r.id); else byEik.set(e, r.id); }
  }
  for (const r of rows) {
    const k = partyKey(r.name);
    if (k.length < 3) continue;
    const list = byKey.get(k) ?? [];
    for (const o of list) union(o, r.id);
    list.push(r.id); byKey.set(k, list);
  }
  const groups = new Map<number, PRow[]>();
  for (const r of rows) { const g = groups.get(find(r.id)) ?? []; g.push(r); groups.set(find(r.id), g); }
  const score = (r: PRow) => (eikOf(r.eik, r.vat_no) ? 1e9 : 0) + (r.uses ?? 0) * 1e3 - r.id / 1e6;
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => score(b) - score(a)));
}
