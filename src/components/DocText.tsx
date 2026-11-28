/** Показва попълнен шаблон: "# " заглавие в центъра, "## " удебелен ред, "> " вдясно, празен ред = нов абзац. */
export default function DocText({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-slate-900 print:text-[12pt]">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => l.startsWith("# "))) return <div key={i} className="text-center">{lines.map((l, k) => <p key={k} className={k === 0 ? "text-lg font-bold tracking-wide" : "text-sm text-slate-600 print:text-slate-800"}>{l.slice(2)}</p>)}</div>;
        if (lines.every((l) => l.startsWith("> "))) return <div key={i} className="text-right">{lines.map((l, k) => <p key={k}>{l.slice(2)}</p>)}</div>;
        return (
          <div key={i} className="print-avoid-break">
            {lines.map((l, k) => l.startsWith("## ")
              ? <p key={k} className="mt-2 font-semibold">{l.slice(3)}</p>
              : l.startsWith("# ") ? <p key={k} className="text-center font-bold">{l.slice(2)}</p>
              : l.startsWith("> ") ? <p key={k} className="text-right">{l.slice(2)}</p>
              : <p key={k} className="whitespace-pre-wrap">{l}</p>)}
          </div>
        );
      })}
    </div>
  );
}
