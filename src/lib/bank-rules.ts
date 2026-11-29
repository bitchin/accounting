// Запомнени правила за контиране на банкови редове без фактура.
// Ключът е IBAN на насрещната страна, а при липса на IBAN – името ѝ без правната форма, малки букви.
import type { StatementLine } from "./statement.ts";

export function ruleKey(l: Pick<StatementLine, "iban" | "counterparty">): string {
  const iban = (l.iban ?? "").replace(/\s/g, "").toUpperCase();
  if (iban.length >= 15) return `iban:${iban}`;
  const name = (l.counterparty ?? "").toLowerCase().replace(/["'„“.,]/g, " ").replace(/(^|\s)(е?оод|ад|еад|ет|сд|кд|gmbh|ltd|llc)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
  return name.length >= 4 ? `name:${name.slice(0, 60)}` : "";
}
