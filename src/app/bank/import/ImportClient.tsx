"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Badge, Card, Explain, cx } from "@/components/ui";
import { input } from "@/lib/styles";
import { money, shortDate } from "@/lib/format";
import { PAY_OTHER } from "@/lib/accounts";
import { decodeBytes, parseStatement, type StatementLine } from "@/lib/statement";
import { importStatement, matchStatement } from "@/lib/actions";
import LinkedText from "@/components/LinkedText";

type Match = Awaited<ReturnType<typeof matchStatement>>;

const conf = {
  high: { label: "Намерена фактура", tone: "green" as const },
  mid: { label: "Вероятно", tone: "amber" as const },
  low: { label: "Проверете", tone: "amber" as const },
};

export default function ImportClient({ accounts = [] }: { accounts?: { code: string; name: string }[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<StatementLine[] | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [choice, setChoice] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, start] = useTransition();
  const [acct, setAcct] = useState(accounts[0]?.code ?? "503");

  function load(buf: ArrayBuffer, name: string) {
    setError(""); setFileName(name);
    const { lines, error } = parseStatement(decodeBytes(buf));
    if (error) { setError(error); return; }
    start(async () => {
      let m: Match;
      try { m = await matchStatement(lines); } catch { setError("Нещо се обърка при търсенето на фактурите. Опитайте пак."); return; }
      setLines(lines); setMatch(m);
      setChoice(m.suggestions.map((s) => (s.dup ? "skip" : s.alloc ? "alloc" : s.invoiceId ? `inv:${s.invoiceId}` : `acc:${s.account}`)));
    });
  }

  async function onFile(f: File | undefined) { if (f) load(await f.arrayBuffer(), f.name); }
  async function sample(f = "primerno-izvlechenie.csv") { const r = await fetch("/" + f); load(await r.arrayBuffer(), f); }

  function save() {
    if (!lines) return;
    const items = lines.map((line, i) => ({ line, c: choice[i], s: match!.suggestions[i] })).filter((x) => x.c !== "skip").map(({ line, c, s }) => ({
      line, invoiceId: c.startsWith("inv:") ? Number(c.slice(4)) : null, account: c.startsWith("acc:") ? c.slice(4) : null, alloc: c === "alloc" ? s.alloc : undefined,
    }));
    const enrich = lines.map((line, i) => ({ line, s: match!.suggestions[i] })).filter((x) => x.s.enrich).map((x) => ({ id: x.s.enrich!, line: x.line }));
    start(async () => {
      try {
        const r = await importStatement(items, acct, enrich);
        router.push(r.rematch ? `/bank?acc=${acct}&imported=${r.saved}&rematched=${r.rematch.payments}&linked=${r.rematch.linked}&pos=${r.rematch.pos}&check=${r.rematch.check}` : `/bank?acc=${acct}&imported=${r.saved}`);
      }
      catch (e) { setError(e instanceof Error ? e.message : "Нещо се обърка при записа."); }
    });
  }

  const toSave = choice.filter((c) => c !== "skip").length;
  const toEnrich = match ? match.suggestions.filter((s) => s.enrich).length : 0;

  return (
    <>
      <Link href="/bank" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Банка</Link>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight md:text-3xl">Качи извлечение</h1>
      <p className="mb-6 text-sm text-slate-500 md:text-base">Програмата сама ще свърже плащанията с фактурите. Вие само проверявате.</p>

      {!match ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card className="p-5 md:p-8">
            <input ref={fileRef} type="file" accept=".csv,.txt,.sta,.mt940,.940,.xml,text/csv,text/xml,application/xml" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
              className="flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-slate-200 px-4 py-10 text-center transition hover:border-emerald-400 hover:bg-emerald-50/40">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">{busy ? <Loader2 className="animate-spin" /> : <Upload />}</span>
              <span className="text-base font-semibold">{busy ? "Чета и търся фактурите…" : "Изберете файл от банката"}</span>
              <span className="text-sm text-slate-500">CSV, MT940 или camt.053 (XML). Може и да го пуснете тук.</span>
            </button>
            {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><LinkedText text={error} newTab /></p>}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
              <button type="button" disabled={busy} onClick={() => sample()} className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline">
                <FileSpreadsheet size={16} />Пробвайте с примерно извлечение
              </button>
              <button type="button" disabled={busy} onClick={() => sample("primerno-izvlechenie.sta")} className="text-sm font-medium text-slate-600 hover:underline">пример MT940</button>
              <button type="button" disabled={busy} onClick={() => sample("primerno-izvlechenie-camt053.xml")} className="text-sm font-medium text-slate-600 hover:underline">пример camt.053</button>
            </div>
            {accounts.length > 1 && <label className="mt-4 block text-sm font-medium">Към коя сметка е извлечението?<select value={acct} onChange={(e) => setAcct(e.target.value)} className={input + " mt-1"}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select></label>}
          </Card>
          <div className="space-y-4">
            <Explain title="Откъде да взема файла?">
              В онлайн банкирането отворете сметката, изберете „Извлечение“ за периода и го изтеглете като CSV, MT940 (SWIFT) или XML (camt.053). Става от всяка българска банка.
            </Explain>
            <Explain title="Какво ще стане">
              <ul className="mt-1 list-disc space-y-1 pl-4">
                <li>Търся номера на фактурата, фирмата и сумата.</li>
                <li>Показвам ви какво съм намерил. Нищо не се записва, преди да потвърдите.</li>
                <li>Плащанията, които вече са въведени, се пропускат.</li>
              </ul>
            </Explain>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-slate-700">{fileName}</span>
            <Badge tone="green">{match.suggestions.filter((s) => s.confidence === "high").length} намерени фактури</Badge>
            <Badge tone="amber">{match.suggestions.filter((s) => s.confidence === "mid" || s.confidence === "low").length} за проверка</Badge>
            <Badge tone="slate">{match.suggestions.filter((s) => !s.dup && !s.invoiceId).length} без фактура</Badge>
            {toEnrich > 0 && <Badge tone="sky">{toEnrich} за допълване</Badge>}
            {match.suggestions.some((s) => s.dup) && <Badge tone="slate">{match.suggestions.filter((s) => s.dup).length} вече записани</Badge>}
            <button onClick={() => { setMatch(null); setLines(null); }} className="ml-auto text-sm font-medium text-slate-500 hover:text-slate-900">Друг файл</button>
          </div>

          <div className="space-y-3 pb-28">
            {lines!.map((l, i) => {
              const s = match.suggestions[i];
              const invs = match.open.filter((o) => (l.direction === "in" ? o.kind === "out" : o.kind === "in"));
              const others = PAY_OTHER.filter((o) => o.dir === "both" || o.dir === l.direction);
              const c = choice[i];
              return (
                <Card key={i} className={cx("p-4 md:p-5", c === "skip" && "opacity-60")}>
                  <div className="flex items-start gap-3">
                    <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", l.direction === "in" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                      {l.direction === "in" ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{l.counterparty || l.description}</p>
                      <p className="break-words text-sm text-slate-500">{l.counterparty ? l.description : ""}{l.counterparty && l.description ? " · " : ""}{shortDate(l.date)}</p>
                    </div>
                    <p className={cx("font-semibold tabular-nums", l.direction === "in" && "text-emerald-700")}>{l.direction === "in" ? "+" : "−"}{money(l.amount)}</p>
                  </div>
                  <div className="mt-3 grid gap-2 md:grid-cols-[1fr_minmax(0,340px)] md:items-center">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                      {s.enrich ? <Badge tone="sky">Ще допълня основанието</Badge> : s.dup ? <Badge tone="slate">Вече записано</Badge> : s.confidence ? <Badge tone={conf[s.confidence].tone}>{conf[s.confidence].label}</Badge> : <Badge tone="slate">Без фактура</Badge>}
                      <span>{s.reason}</span>
                      {s.alloc && c === "alloc" && <span className="w-full text-xs text-slate-500">{s.alloc.map((a) => { const o = match.open.find((x) => x.id === a.id); return `${o ? o.number.replace(/^0+/, "") : a.id}: ${money(a.amount)}`; }).join(" · ")}</span>}
                    </p>
                    <select aria-label="Свържи с" className={input} value={c} onChange={(e) => setChoice((p) => p.map((v, j) => (j === i ? e.target.value : v)))}>
                      {s.alloc && <option value="alloc">Разпредели по {s.alloc.length} {s.alloc.length === 1 ? "фактура" : "фактури"} ({money(s.alloc.reduce((t, a) => t + a.amount, 0))})</option>}
                      {invs.length > 0 && <optgroup label={l.direction === "in" ? "Клиентът плаща фактура" : "Плащате фактура"}>
                        {invs.map((o) => <option key={o.id} value={`inv:${o.id}`}>{o.label} (остават {money(o.left)})</option>)}
                      </optgroup>}
                      <optgroup label="Без фактура">
                        {others.map((o) => <option key={o.account} value={`acc:${o.account}`}>{o.label}</option>)}
                      </optgroup>
                      <option value="skip">Пропусни този ред</option>
                    </select>
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:bottom-0 lg:left-64 print:hidden">
            <div className="mx-auto flex max-w-5xl items-center gap-3">
              <p className="flex-1 text-sm text-slate-600">{error ? <span className="text-rose-700"><LinkedText text={error} newTab /></span> : <>Ще се запишат <b>{toSave}</b> плащания и ще се осчетоводят автоматично.{toEnrich > 0 && <> При <b>{toEnrich}</b> вече записани ще допълня основанието и ще ги засека наново.</>}</>}</p>
              <button disabled={busy || (!toSave && !toEnrich)} onClick={save} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40">
                {busy ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}Запиши
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
