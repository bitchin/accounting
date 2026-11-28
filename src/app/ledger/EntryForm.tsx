"use client";
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Card, cx } from "@/components/ui";
import { input } from "@/lib/styles";
import { money } from "@/lib/format";
import type { FormState } from "@/lib/ledger-actions";
import DateInput from "@/components/DateInput";

type Acc = { code: string; name: string };
type L = { account: string; debit: string; credit: string };
type Tpl = { id: number; name: string; description: string; lines: { account: string; debit: number; credit: number }[] };
const blank = (): L => ({ account: "", debit: "", credit: "" });
const cents = (v: string) => Math.round(parseFloat((v || "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const eur = (c: number) => (c ? (c / 100).toFixed(2) : "");

export default function EntryForm({ mode, action, accounts, parties = [], templates = [], initial, extra }: {
  mode: "manual" | "opening";
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  accounts: Acc[]; parties?: { id: number; name: string }[]; templates?: Tpl[]; extra?: React.ReactNode;
  initial?: { id?: number; date: string; description?: string; doc_no?: string; party_id?: number | null; lines: { account: string; debit: number; credit: number }[] };
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const start = initial?.lines.length ? initial.lines.map((l) => ({ account: l.account, debit: eur(l.debit), credit: eur(l.credit) })) : [blank(), blank()];
  const [lines, setLines] = useState<L[]>(start);
  const [desc, setDesc] = useState(initial?.description ?? "");
  const names = useMemo(() => new Map(accounts.map((a) => [a.code, a.name])), [accounts]);
  const d = lines.reduce((s, l) => s + cents(l.debit), 0), c = lines.reduce((s, l) => s + cents(l.credit), 0);
  const set = (i: number, k: keyof L, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v, ...(k === "debit" && v ? { credit: "" } : {}), ...(k === "credit" && v ? { debit: "" } : {}) } : l)));
  const applyTpl = (id: string) => {
    const t = templates.find((x) => String(x.id) === id);
    if (!t) return;
    setDesc(t.description);
    setLines(t.lines.map((l) => ({ account: l.account, debit: eur(l.debit), credit: eur(l.credit) })));
  };
  return (
    <form action={formAction} className="space-y-5">
      {initial?.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <datalist id="acc-list">{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
      {state?.error && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-100">{state.error}</div>}

      <Card className="space-y-4 p-5 md:p-6">
        {mode === "manual" && templates.length > 0 && !initial?.id && (
          <div>
            <label className="mb-1.5 block text-sm font-medium">Започни от шаблон</label>
            <select className={input} defaultValue="" onChange={(e) => applyTpl(e.target.value)}>
              <option value="">Без шаблон</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="mb-1.5 block text-sm font-medium">{mode === "opening" ? "Салда към дата" : "Дата"}</label><DateInput name="date" required defaultValue={initial?.date} className={input} /></div>
          {mode === "manual" && <div><label className="mb-1.5 block text-sm font-medium">Документ №</label><input name="doc_no" defaultValue={initial?.doc_no ?? ""} className={input} placeholder="по желание" /></div>}
        </div>
        {mode === "manual" && <>
          <div><label className="mb-1.5 block text-sm font-medium">Основание</label><input name="description" required value={desc} onChange={(e) => setDesc(e.target.value)} className={input} placeholder="напр. Начисляване на лихва по заем" /></div>
          <div>
            <label className="mb-1.5 block text-sm font-medium">Партньор</label>
            <select name="party_id" defaultValue={initial?.party_id ?? ""} className={input}>
              <option value="">Без партньор</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          {extra}
        </>}
      </Card>

      <Card className="p-5 md:p-6">
        <div className="mb-3 hidden grid-cols-[1fr_120px_120px_40px] gap-2 text-xs font-medium uppercase tracking-wide text-slate-500 sm:grid">
          <span>Сметка</span><span className="text-right">Дебит, €</span><span className="text-right">Кредит, €</span><span />
        </div>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_120px_120px_40px] sm:bg-transparent sm:p-0">
              <div className="col-span-2 sm:col-span-1">
                <input list="acc-list" value={l.account} onChange={(e) => set(i, "account", e.target.value.trim())} placeholder="код или име, напр. 602" className={input} aria-label={`Сметка ред ${i + 1}`} />
                <p className={cx("mt-1 truncate text-xs", l.account && !names.has(l.account) ? "text-rose-600" : "text-slate-500")}>{l.account ? names.get(l.account) ?? "Няма такава сметка" : " "}</p>
              </div>
              <input inputMode="decimal" value={l.debit} onChange={(e) => set(i, "debit", e.target.value)} placeholder="Дебит" className={input + " text-right"} aria-label={`Дебит ред ${i + 1}`} />
              <input inputMode="decimal" value={l.credit} onChange={(e) => set(i, "credit", e.target.value)} placeholder="Кредит" className={input + " text-right"} aria-label={`Кредит ред ${i + 1}`} />
              <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="col-span-2 flex h-10 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 sm:col-span-1 sm:h-12" aria-label="Премахни реда"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, blank()])} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50"><Plus size={16} />Добави ред</button>
        <div className={cx("mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm", d === c && d > 0 ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900")}>
          <span>Дебит {money(d)} · Кредит {money(c)}</span>
          <b>{d === c ? (d > 0 ? "Балансира ✓" : "Въведете суми") : `Разлика ${money(Math.abs(d - c))}`}</b>
        </div>
      </Card>

      {mode === "manual" && !initial?.id && (
        <details className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
          <summary className="cursor-pointer text-sm font-medium">Запази и като шаблон за повтарящи се записи</summary>
          <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" name="save_template" />Запази като шаблон</label>
          <input name="template_name" placeholder="Име на шаблона, напр. Наем за офиса" className={input + " mt-2"} />
        </details>
      )}
      <button disabled={pending} className="h-12 w-full rounded-xl bg-emerald-600 px-8 text-base font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60 sm:w-auto">{pending ? "Записване…" : mode === "opening" ? "Запази началните салда" : "Запиши"}</button>
    </form>
  );
}
