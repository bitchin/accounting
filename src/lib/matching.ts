import "server-only";
import { db } from "./db";
import { listInvoices } from "./queries";
import type { StatementLine } from "./statement";
import { ruleKey } from "./bank-rules";
import { accountName } from "./accounts";

export type OpenInvoice = { id: number; kind: "out" | "in"; number: string; party: string; left: number; label: string };
export type Suggestion = {
  dup: boolean;
  invoiceId: number | null;
  confidence: "high" | "mid" | "low" | null;
  account: string;
  reason: string;
};

const LEGAL = /\b(е?оод|ад|еад|ет|сд|кд|гмбх|gmbh|ltd|llc|sa|srl|ag|kg|ооd)\b/gi;
const tokens = (s: string) => s.toLowerCase().replace(LEGAL, " ").split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 4);

function hasNumber(text: string, number: string) {
  const short = number.replace(/^0+/, "");
  const variants = [number, short].filter((v) => v.length >= 3);
  return variants.some((v) => new RegExp(`(^|[^\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{N}]|$)`, "u").test(text));
}

function ruleAccount(l: StatementLine): { account: string; reason: string } {
  const t = `${l.counterparty} ${l.description}`.toLowerCase();
  if (l.direction === "out" && /такса|комисион|fee|поддръжка|обслужване/.test(t)) return { account: "602", reason: "Прилича на банкова такса." };
  if (l.direction === "out" && /(^|[^а-я])ддс([^а-я]|$)|данък върху добавената/.test(t)) return { account: "4539", reason: "Прилича на плащане на ДДС към НАП." };
  if (l.direction === "out" && /заплат|възнагражд/.test(t)) return { account: "421", reason: "Прилича на изплатена заплата." };
  if (l.direction === "in" && /капитал|вноска от съдружник/.test(t)) return { account: "101", reason: "Прилича на вноска в капитала." };
  return { account: "498", reason: "Не намерих фактура. Изберете какво е, или го оставете за счетоводителя." };
}

export async function openInvoices(): Promise<OpenInvoice[]> {
  return (await listInvoices()).filter((i) => i.status !== "paid").map((i) => ({
    id: i.id, kind: i.kind, number: i.number, party: i.party, left: i.net + i.vat - i.paid, label: `${i.party} · ф-ра ${i.number}`,
  }));
}

export async function suggest(lines: StatementLine[]): Promise<{ open: OpenInvoice[]; suggestions: Suggestion[] }> {
  const pg = await db();
  const open = await openInvoices();
  const { rows: existing } = await pg.query<{ date: string; direction: string; amount: number }>("select date::text, direction, amount from payments");
  const seen = new Set(existing.map((p) => `${p.date}|${p.direction}|${p.amount}`));
  const learned = new Map((await pg.query<{ rule_key: string; direction: string; account: string }>("select rule_key, direction, account from bank_rules")).rows.map((r) => [`${r.rule_key}|${r.direction}`, r.account]));

  const suggestions = lines.map((l): Suggestion => {
    const key = `${l.date}|${l.direction}|${l.amount}`;
    if (seen.has(key)) return { dup: true, invoiceId: null, confidence: null, account: "", reason: "Вече има плащане със същата дата и сума. Няма да го запиша втори път." };
    const text = `${l.counterparty} ${l.description}`.toLowerCase();
    const textTokens = new Set(tokens(text));
    const cands = open.filter((i) => (l.direction === "in" ? i.kind === "out" : i.kind === "in")).map((i) => {
      const num = hasNumber(text, i.number);
      const amt = i.left === l.amount;
      const name = tokens(i.party).some((t) => textTokens.has(t));
      return { i, num, amt, name, score: (num ? 4 : 0) + (amt ? 2 : 0) + (name ? 1 : 0) };
    }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);

    const best = cands[0];
    if (best) {
      const sameAmt = cands.filter((c) => c.amt).length;
      const { i, num, amt, name } = best;
      if ((num && amt) || (amt && name))
        return { dup: false, invoiceId: i.id, confidence: "high", account: "", reason: num ? "Номерът на фактурата е в основанието и сумата съвпада." : "Фирмата и сумата съвпадат." };
      if (num)
        return { dup: false, invoiceId: i.id, confidence: "mid", account: "", reason: l.amount < i.left ? "Номерът съвпада, но сумата е по-малка. Ще остане да се доплати." : "Номерът съвпада, но сумата е различна." };
      if (amt && sameAmt === 1)
        return { dup: false, invoiceId: i.id, confidence: "mid", account: "", reason: "Само сумата съвпада. Проверете фирмата." };
      if (name && !amt)
        return { dup: false, invoiceId: i.id, confidence: "low", account: "", reason: l.amount < i.left ? "Фирмата съвпада, но сумата е частична (напр. аванс). Проверете." : "Фирмата съвпада, но сумата е различна. Проверете." };
    }
    const rk = ruleKey(l), memo = rk ? learned.get(`${rk}|${l.direction}`) : undefined;
    const r = memo ? { account: memo, reason: `Запомнено: предишния път тази фирма е осчетоводена като „${accountName(memo)}“.` } : ruleAccount(l);
    return { dup: false, invoiceId: null, confidence: null, ...r };
  });
  return { open, suggestions };
}
