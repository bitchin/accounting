import "server-only";
import { db } from "./db";
import { listInvoices } from "./queries";
import type { StatementLine } from "./statement";
import { ruleKey } from "./bank-rules";
import { accountName } from "./accounts";
import type { PGlite } from "@electric-sql/pglite";
import { matchLines, words } from "./match-core";

export type OpenInvoice = { id: number; kind: "out" | "in"; number: string; party: string; left: number; label: string };
export type Suggestion = {
  dup: boolean;
  invoiceId: number | null;
  /** Разпределение по няколко фактури (едно плащане за няколко фактури). */
  alloc?: { id: number; amount: number }[];
  confidence: "high" | "mid" | "low" | null;
  /** Вече записано плащане с по-кратко основание: при запис се допълва и се засича наново. */
  enrich?: number;
  account: string;
  reason: string;
};

/** Ключ на банков ред: по него се познава вече качен ред, дори ако плащането е разделено по фактури. */
export const stmtKey = (l: StatementLine) => `${l.date}|${l.direction}|${l.amount}|${`${l.counterparty} ${l.description}`.replace(/\s+/g, " ").trim().slice(0, 200)}`;

/** Думите от името на нашата фирма не се броят за съвпадение с контрагент. */
export async function ownWords(pg: Pick<PGlite, "query">) {
  const n = (await pg.query<{ name: string }>("select name from settings where id=1")).rows[0]?.name ?? "";
  return new Set(words(n));
}

function ruleAccount(l: StatementLine): { account: string; reason: string } {
  const t = `${l.counterparty} ${l.description}`.toLowerCase();
  if (l.direction === "out" && /такса|комисион|fee|поддръжка|обслужване/.test(t)) return { account: "602", reason: "Прилича на банкова такса." };
  if (l.direction === "out" && /(^|[^а-я])ддс([^а-я]|$)|данък върху добавената/.test(t)) return { account: "4539", reason: "Прилича на плащане на ДДС към НАП." };
  if (l.direction === "out" && /заплат|възнагражд/.test(t)) return { account: "421", reason: "Прилича на изплатена заплата." };
  if (l.direction === "in" && /капитал|вноска от съдружник/.test(t)) return { account: "101", reason: "Прилича на вноска в капитала." };
  return { account: "498", reason: "Не намерих фактура. Изберете какво е, или го оставете за счетоводителя." };
}

export async function openInvoices(): Promise<(OpenInvoice & { date: string })[]> {
  return (await listInvoices()).filter((i) => i.status !== "paid" && i.doc_type !== "credit").map((i) => ({
    id: i.id, kind: i.kind, number: i.number, party: i.party, date: i.date, left: i.net + i.vat - i.paid - i.credited, label: `${i.party} · ф-ра ${i.number}`,
  })).filter((i) => i.left > 0);
}

export async function suggest(lines: StatementLine[]): Promise<{ open: OpenInvoice[]; suggestions: Suggestion[] }> {
  const pg = await db();
  const open = await openInvoices();
  const { rows: existing } = await pg.query<{ id: number; date: string; direction: string; amount: number; description: string; stmt_key: string | null }>("select id, date::text, direction, amount, description, stmt_key from payments where fiscal_id is null order by id");
  const seen = new Set(existing.filter((p) => !p.stmt_key).map((p) => `${p.date}|${p.direction}|${p.amount}`));
  const seenKey = new Set(existing.map((p) => p.stmt_key).filter(Boolean));
  // старите записи без ключ: всеки може да се допълни най-много веднъж
  const legacy = new Map<string, { id: number; description: string }[]>();
  for (const p of existing.filter((p) => !p.stmt_key)) { const k = `${p.date}|${p.direction}|${p.amount}`; legacy.set(k, [...(legacy.get(k) ?? []), p]); }
  const norm = (x: string) => x.replace(/\s+/g, " ").trim();
  const learned = new Map((await pg.query<{ rule_key: string; direction: string; account: string }>("select rule_key, direction, account from bank_rules")).rows.map((r) => [`${r.rule_key}|${r.direction}`, r.account]));
  const fresh = lines.map((l) => !seenKey.has(stmtKey(l)) && !seen.has(`${l.date}|${l.direction}|${l.amount}`));
  const res = matchLines(lines.map((l, i) => (fresh[i] ? l : { ...l, amount: 0 })), open, await ownWords(pg));

  const suggestions = lines.map((l, i): Suggestion => {
    if (!fresh[i]) {
      const label = norm([l.counterparty, l.description].filter(Boolean).join(" · "));
      const pool = legacy.get(`${l.date}|${l.direction}|${l.amount}`) ?? [];
      const j = pool.findIndex((p) => norm(p.description) !== label && label.length > norm(p.description).length);
      const same = pool.findIndex((p) => norm(p.description) === label);
      if (same >= 0) pool.splice(same, 1);
      else if (j >= 0) { const [p] = pool.splice(j, 1); return { dup: true, enrich: p.id, invoiceId: null, confidence: null, account: "", reason: "Вече е записано, но тук основанието е по-пълно (напр. с номера на фактури). При запис ще го допълня и ще засека наново." }; }
      return { dup: true, invoiceId: null, confidence: null, account: "", reason: "Вече има такова плащане. Няма да го запиша втори път." };
    }
    const r = res[i];
    if (r.kind === "pos") return { dup: false, invoiceId: null, confidence: null, account: r.account, reason: r.reason };
    if (r.kind === "invoice") return { dup: false, invoiceId: r.alloc[0].id, alloc: r.alloc.length > 1 || r.alloc[0].amount !== l.amount ? r.alloc : undefined, confidence: r.confidence, account: "", reason: r.reason };
    const rk = ruleKey(l), memo = rk ? learned.get(`${rk}|${l.direction}`) : undefined;
    const x = memo ? { account: memo, reason: `Запомнено: предишния път тази фирма е осчетоводена като „${accountName(memo)}“.` } : ruleAccount(l);
    return { dup: false, invoiceId: null, confidence: null, ...x };
  });
  return { open, suggestions };
}
