"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, cx } from "@/components/ui";
import { input } from "@/lib/styles";
import { money, todayIso } from "@/lib/format";
import { savePayment } from "@/lib/actions";
import { CASH_OTHER, CASH_LIMIT } from "@/lib/accounts";
import Notice from "@/components/Notice";
import DateInput from "@/components/DateInput";

type Open = { id: number; kind: "out" | "in"; label: string; left: number };
const OTHER = [
  { account: "602", label: "Банкова такса или услуга", dir: "out" },
  { account: "609", label: "Друг разход", dir: "out" },
  { account: "4539", label: "ДДС към НАП", dir: "out" },
  { account: "501", label: "Теглене в брой (към касата)", dir: "out" },
  { account: "709", label: "Друг приход", dir: "in" },
  { account: "411", label: "Плащане на начислена лихва от клиент", dir: "in" },
  { account: "101", label: "Внасяне на капитал от собственика", dir: "in" },
] as const;

export default function PaymentForm({ open, preselect, cash, err, accounts = [], account, otherAccount }: { open: Open[]; preselect?: string; cash?: boolean; err?: string; accounts?: { code: string; name: string }[]; account?: string; /** „Друго“ с избрано основание (сметка), напр. от линк в подсказка. */ otherAccount?: string }) {
  const [bankAcc, setBankAcc] = useState(account && accounts.some((a) => a.code === account) ? account : accounts[0]?.code ?? "503");
  // преводи между собствените банкови сметки
  const transfers = cash ? [] : accounts.filter((a) => a.code !== bankAcc).map((a) => ({ account: a.code, label: `Превод към „${a.name}“`, dir: "out" }));
  const opts: readonly { account: string; label: string; dir: string }[] = cash ? CASH_OTHER : [...OTHER, ...transfers];
  const [mode, setMode] = useState<"invoice" | "other">(open.length && !(otherAccount && opts.some((o) => o.account === otherAccount)) ? "invoice" : "other");
  const [inv, setInv] = useState(open.some((o) => String(o.id) === preselect) ? preselect! : String(open[0]?.id ?? ""));
  const sel = open.find((o) => String(o.id) === inv);
  const [amount, setAmount] = useState(sel ? (sel.left / 100).toFixed(2) : "");
  const [acc, setAcc] = useState<string>(otherAccount && opts.some((o) => o.account === otherAccount) ? otherAccount : opts[0].account);
  const other = opts.find((o) => o.account === acc) ?? opts[0];
  const [dir, setDir] = useState<"in" | "out">("out");
  const direction = other.dir === "both" ? dir : other.dir;
  const big = cash && Math.round(parseFloat(amount.replace(",", ".")) * 100) >= CASH_LIMIT;
  return (
    <form action={savePayment}>
      {cash ? <input type="hidden" name="money_account" value="501" /> : <input type="hidden" name="money_account" value={bankAcc} />}
      <Link href={cash ? "/cash" : "/bank"} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{cash ? "Каса" : "Банка"}</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">{cash ? "Плащане в брой" : "Ново плащане"}</h1>
      <Notice err={err} />
      <div className="mb-6 inline-flex rounded-xl bg-slate-200/60 p-1">
        {([["invoice", "По фактура"], ["other", "Друго"]] as const).map(([k, l]) => (
          <button type="button" key={k} onClick={() => setMode(k)} className={cx("rounded-lg px-4 py-2 text-sm font-medium transition", mode === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="space-y-5 p-5 md:p-6">
          {!cash && accounts.length > 1 && (
            <div>
              <label className="mb-1.5 block text-sm font-medium">От / към коя сметка?</label>
              <select className={input} value={bankAcc} onChange={(e) => { setBankAcc(e.target.value); if (acc === e.target.value) setAcc(opts[0].account); }}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select>
            </div>
          )}
          {mode === "invoice" ? (
            <div>
              <label className="mb-1.5 block text-sm font-medium">Коя фактура?</label>
              <select name="invoice_id" className={input} value={inv} onChange={(e) => { setInv(e.target.value); const o = open.find((x) => String(x.id) === e.target.value); if (o) setAmount((o.left / 100).toFixed(2)); }}>
                {open.map((o) => <option key={o.id} value={o.id}>{o.kind === "out" ? "Получавам: " : "Плащам: "}{o.label} ({money(o.left)})</option>)}
              </select>
            </div>
          ) : (
            <>
              <input type="hidden" name="direction" value={direction} />
              <input type="hidden" name="account" value={acc} />
              <div>
                <label className="mb-1.5 block text-sm font-medium">Какво е?</label>
                <select className={input} value={acc} onChange={(e) => setAcc(e.target.value)}>{opts.map((o) => <option key={o.account} value={o.account}>{o.label}</option>)}</select>
              </div>
              {other.dir === "both" && (
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  {([["out", "Излизат пари"], ["in", "Влизат пари"]] as const).map(([k, l]) => (
                    <button type="button" key={k} onClick={() => setDir(k)} className={cx("rounded-lg px-4 py-2 text-sm font-medium", dir === k ? "bg-white shadow-sm" : "text-slate-600")}>{l}</button>
                  ))}
                </div>
              )}
              <div><label className="mb-1.5 block text-sm font-medium">Описание</label><input name="description" className={input} placeholder="напр. Такса за превод" /></div>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1.5 block text-sm font-medium">Сума, EUR</label><input name="amount" required inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Дата</label><DateInput name="date" defaultValue={todayIso()} className={input} /></div>
          </div>
          {cash && (mode === "invoice" ? sel?.kind === "out" : direction === "in") && (
            <div className="space-y-2 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-100">
              <p className="text-sm text-amber-950">Получавате пари в брой. Обикновено трябва да издадете <b>касова бележка от фискално устройство</b> (Наредба Н-18). Без нея рискувате глоба при проверка, дори да има фактура.</p>
              <div><label className="mb-1.5 block text-sm font-medium">Номер на касовата бележка</label><input name="receipt_no" className={input} placeholder="напр. 0001234 (по желание)" /></div>
            </div>
          )}
          {big && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Плащания от 10 000 лв. (5 112,92 €) нагоре по закон се правят само по банка.</p>}
          <button className="h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white transition hover:bg-emerald-700 sm:w-auto sm:px-8">Запиши плащането</button>
        </Card>
        <Explain title="Какво ще стане">
          {mode === "invoice"
            ? (sel?.kind === "out" ? `Парите влизат в ${cash ? "касата" : "банката"}, а фактурата се отбелязва като платена (изцяло или частично).` : `Парите излизат от ${cash ? "касата" : "банката"}, а задължението към доставчика намалява.`)
            : cash ? "Плащането се записва в касовата книга и в счетоводството. Пазете касовия бон или разписката. Касата не може да е на минус." : "Плащането се записва в банката и в счетоводството по правилната сметка. Ако не сте сигурни какво е, изберете „Друг разход“ и счетоводителят ще го уточни."}
        </Explain>
      </div>
    </form>
  );
}
