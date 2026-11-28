// Аналитични (подсметки) и собствени сметки към сметкоплана
import type { PGlite, Transaction } from "@electric-sql/pglite";

type Q = PGlite | Transaction;

const ready = new WeakSet<object>();
export async function ensureChart(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(`alter table accounts add column if not exists parent text;
    alter table accounts add column if not exists active boolean not null default true;
    alter table accounts add column if not exists custom boolean not null default false;`);
  ready.add(pg);
}

export type ChartRow = { code: string; name: string; type: string; parent: string | null; active: boolean; custom: boolean; used: boolean };

export async function chartRows(pg: Q): Promise<ChartRow[]> {
  await ensureChart(pg);
  return (await pg.query<ChartRow>(`select a.code, a.name, a.type, a.parent, a.active, a.custom,
    exists(select 1 from journal_lines l where l.account=a.code) used from accounts a order by a.code`)).rows;
}

/** Проверка на код на подсметка: започва с кода на основната сметка, после цифри (по желание с / . или -). */
export function subCodeError(parent: string, code: string): string | null {
  if (!/^[0-9][0-9/.\-A-Za-z]{2,14}$/.test(code)) return "Кодът може да съдържа цифри и знаците / . - (до 15 знака).";
  if (!code.startsWith(parent) || code === parent) return `Кодът на подсметката трябва да започва с ${parent}, напр. ${parent}1 или ${parent}/1.`;
  if (!/^[/.\-]?[0-9A-Za-z]{1,8}$/.test(code.slice(parent.length))) return `След ${parent} добавете номер, напр. ${parent}1 или ${parent}/1.`;
  return null;
}
