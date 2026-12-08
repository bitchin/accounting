import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { PLACES, safeHref } from "@/lib/places";

// Линкове в съобщенията: всяко „направете това в …“ води направо до мястото.
// Работи и в сървърни, и в клиентски компоненти.

const LINK = "font-semibold underline decoration-current/40 underline-offset-2 hover:decoration-current";

/** Линк към място в програмата в текста на съобщение или подсказка. newTab: в нов раздел (за да не се губи попълнена форма). */
export function Go({ href, children, newTab }: { href: string; children: ReactNode; newTab?: boolean }) {
  return (
    <Link href={href} className={LINK} {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>
      {children}{newTab && <ArrowUpRight size={12} className="ml-0.5 inline align-[-1px]" aria-label="(в нов раздел)" />}
    </Link>
  );
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = PLACES.map(([n]) => esc(n)).join("|");
// „Име“  или  раздел/менюто/меню Име (без кавички)
const AUTO = new RegExp(`„(${names})“|((?:раздел|менюто|меню) )(${names})(?![\\p{L}\\d])`, "gu");
const EXPLICIT = /\[([^\]\n]+)\]\((\/[^)\s]*)\)/g;
const hrefOf = new Map(PLACES);

function auto(text: string, key: string, newTab?: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, i = 0;
  for (const m of text.matchAll(AUTO)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (m[1]) out.push("„", <Go key={`${key}a${i++}`} href={hrefOf.get(m[1])!} newTab={newTab}>{m[1]}</Go>, "“");
    else out.push(m[2], <Go key={`${key}a${i++}`} href={hrefOf.get(m[3])!} newTab={newTab}>{m[3]}</Go>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Текст на съобщение с линкове: [текст](/адрес) и имената на страници от менюто в кавички. */
export function linkify(text: string, newTab?: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, i = 0;
  for (const m of text.matchAll(EXPLICIT)) {
    const at = m.index ?? 0;
    const href = safeHref(m[2]);
    if (!href) continue;
    if (at > last) out.push(...auto(text.slice(last, at), `t${i}`, newTab));
    out.push(<Go key={`e${i++}`} href={href} newTab={newTab}>{m[1]}</Go>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(...auto(text.slice(last), "z", newTab));
  return out;
}

export default function LinkedText({ text, newTab }: { text?: string | null | false; newTab?: boolean }) {
  if (!text) return null;
  return <>{linkify(text, newTab)}</>;
}
