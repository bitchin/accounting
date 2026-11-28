"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Send, Sparkles, Trash2 } from "lucide-react";
import { ask } from "@/lib/assistant-actions";
import { cx } from "@/components/ui";

type Msg = { role: "user" | "assistant"; content: string; error?: boolean };

const SUGGEST = [
  "Колко пари имаме в банката и кой ни дължи?",
  "Колко ДДС трябва да платим този месец?",
  "Кои фактури са просрочени?",
  "Колко ни струват заплатите този месец?",
  "Какви срокове наближават?",
  "Печелим ли тази година?",
];

/** Минимален markdown: връзки [текст](/път), **удебелено**, редове и списъци. Само вътрешни връзки. */
function Rich({ text }: { text: string }) {
  return <>{text.split("\n").map((line, i) => {
    const parts: React.ReactNode[] = [];
    const re = /\[([^\]]+)\]\((\/[^)\s]*)\)|\*\*([^*]+)\*\*/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(line))) {
      if (m.index > last) parts.push(line.slice(last, m.index));
      if (m[1]) parts.push(<Link key={k++} href={m[2]} className="font-semibold text-emerald-700 underline">{m[1]}</Link>);
      else parts.push(<b key={k++}>{m[3]}</b>);
      last = m.index + m[0].length;
    }
    if (last < line.length) parts.push(line.slice(last));
    const bullet = /^\s*[-•*]\s+/.test(line);
    if (bullet && typeof parts[0] === "string") parts[0] = (parts[0] as string).replace(/^\s*[-•*]\s+/, "");
    return line.trim() === "" ? <div key={i} className="h-2" /> : <p key={i} className={bullet ? "relative pl-4 before:absolute before:left-0 before:content-['•']" : ""}>{parts}</p>;
  })}</>;
}

export default function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [busy, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: t }];
    setMsgs(next); setQ("");
    start(async () => {
      try {
        const r = await ask(next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })));
        setMsgs((p) => [...p, r.ok ? { role: "assistant", content: r.answer } : { role: "assistant", content: r.error, error: true }]);
      } catch {
        setMsgs((p) => [...p, { role: "assistant", content: "Няма връзка със сървъра. Опитайте пак.", error: true }]);
      }
    });
  }

  return (
    <div className="flex min-h-[60vh] flex-col">
      <div className="flex-1 space-y-4 pb-4">
        {msgs.length === 0 && (
          <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
            <p className="flex items-center gap-2 font-semibold"><Sparkles size={18} className="text-emerald-600" />Попитайте каквото и да е за фирмата</p>
            <p className="mt-1 text-sm text-slate-600">Асистентът чете данните в програмата и отговаря с прости думи. Той не променя нищо.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGEST.map((s) => <button key={s} type="button" onClick={() => send(s)} className="rounded-full bg-slate-50 px-3 py-1.5 text-left text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:ring-emerald-200">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cx("max-w-[88%] space-y-1 rounded-2xl px-4 py-3 text-[15px] leading-relaxed",
              m.role === "user" ? "bg-emerald-600 text-white" : m.error ? "bg-rose-50 text-rose-900 ring-1 ring-rose-100" : "bg-white text-slate-800 ring-1 ring-slate-200")}>
              {m.role === "user" ? m.content : <Rich text={m.content} />}
            </div>
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />Проверявам данните…</div>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(q); }} className="sticky bottom-20 z-10 flex items-end gap-2 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-200 md:bottom-4">
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={1} placeholder="Напишете въпрос…" aria-label="Въпрос"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(q); } }}
          className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border-0 px-3 py-2.5 text-base focus:outline-none" />
        {msgs.length > 0 && <button type="button" onClick={() => setMsgs([])} title="Нов разговор" className="grid h-11 w-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"><Trash2 size={18} /></button>}
        <button disabled={busy || !q.trim()} className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40" aria-label="Изпрати"><Send size={18} /></button>
      </form>
    </div>
  );
}
