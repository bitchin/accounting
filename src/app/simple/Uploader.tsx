"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Check, FileUp, Inbox, Loader2, Sparkles, X } from "lucide-react";
import { scanInvoice, type ScanResult } from "@/lib/actions";
import { quickSaveInvoice, sendToAccountant } from "@/lib/simple-actions";
import { money } from "@/lib/format";
import { fmtCur } from "@/lib/fx";

type Ok = Extract<ScanResult, { ok: true }>;
type Item = {
  key: string; name: string; status: "reading" | "ready" | "saving" | "saved" | "inbox" | "error";
  scan?: Ok; kind?: "out" | "in"; msg?: string; id?: number; number?: string;
};

async function shrink(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.type === "image/gif") return f;
  try {
    const bmp = await createImageBitmap(f);
    const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

const eur = (s: string) => Math.round((parseFloat(s) || 0) * 100);

/** Качване на много фактури наведнъж: програмата ги разчита, вие само потвърждавате. */
export default function Uploader() {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [hint, setHint] = useState<"auto" | "out" | "in">("auto");
  const upd = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function handle(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.size);
    const fresh = list.map((f) => ({ key: `${Date.now()}-${Math.random()}`, name: f.name, status: "reading" as const }));
    setItems((xs) => [...fresh, ...xs]);
    // една по една, за да не претоварим разпознаването
    for (let i = 0; i < list.length; i++) {
      const f = list[i], key = fresh[i].key;
      const fd = new FormData();
      fd.append("file", await shrink(f));
      let r: ScanResult;
      try { r = await scanInvoice(fd); } catch { r = { ok: false, code: "failed", message: "Файлът е твърде голям или връзката прекъсна." }; }
      if (r.ok) { upd(key, { status: "ready", scan: r, kind: hint === "auto" ? r.kind : hint }); continue; }
      // няма ключ за разпознаване или не стана: файлът отива при счетоводителя
      const fb = new FormData();
      fb.append("file", f);
      fb.append("note", hint === "out" ? "Приход (продажба)" : hint === "in" ? "Разход (покупка)" : "Документ от опростения екран");
      const s = await sendToAccountant(fb).catch(() => ({ ok: false, err: "Неуспешно качване." }));
      upd(key, s.ok ? { status: "inbox", msg: r.code === "nokey" ? "Автоматичното разчитане не е включено, затова документът е изпратен на счетоводителя." : `${r.message} Документът е изпратен на счетоводителя.` } : { status: "error", msg: s.err });
    }
  }

  async function save(it: Item) {
    if (!it.scan || !it.kind) return;
    upd(it.key, { status: "saving" });
    const r = await quickSaveInvoice({ kind: it.kind, prefill: it.scan.prefill, scanFile: it.scan.scanFile }).catch(() => ({ ok: false as const, err: "Връзката прекъсна." }));
    upd(it.key, r.ok ? { status: "saved", id: r.id, number: r.number } : { status: "ready", msg: r.err });
  }

  const ready = items.filter((i) => i.status === "ready");
  return (
    <div>
      <div className="mb-3 inline-flex rounded-xl bg-slate-100 p-1 text-sm">
        {([["auto", "Програмата да разбере"], ["out", "Продажби (приход)"], ["in", "Покупки (разход)"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setHint(k)} className={"rounded-lg px-3 py-1.5 font-medium transition " + (hint === k ? "bg-white shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files); }}
        className={"flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition " + (drag ? "border-sky-400 bg-sky-50" : "border-slate-300 bg-white hover:border-sky-300 hover:bg-sky-50/50")}>
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sky-100 text-sky-700"><FileUp size={24} /></span>
        <span className="font-semibold">Пуснете фактурите тук или натиснете за избор</span>
        <span className="text-sm text-slate-500">PDF или снимки, по няколко наведнъж. На телефона може и направо с камерата.</span>
      </button>
      <input ref={input} type="file" multiple accept="application/pdf,image/*" className="hidden" onChange={(e) => { if (e.target.files) handle(e.target.files); e.target.value = ""; }} />

      {items.length > 0 && (
        <div className="mt-4 space-y-2">
          {ready.length > 1 && (
            <button type="button" onClick={() => ready.forEach(save)} className="mb-1 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Check size={16} />Запиши всички {ready.length}</button>
          )}
          {items.map((it) => {
            const p = it.scan?.prefill;
            const net = p ? (p.lines?.length ? p.lines.reduce((s, l) => s + eur(l.price) * (parseFloat(l.qty) || 1), 0) : eur(p.price)) : 0;
            return (
              <div key={it.key} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
                <div className="flex items-start gap-3">
                  <span className={"grid h-9 w-9 shrink-0 place-items-center rounded-lg " + (it.kind === "out" ? "bg-emerald-50 text-emerald-700" : it.kind === "in" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500")}>
                    {it.status === "reading" || it.status === "saving" ? <Loader2 size={17} className="animate-spin" /> : it.status === "inbox" ? <Inbox size={17} /> : it.kind === "out" ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    {p ? (
                      <>
                        <p className="truncate font-medium">{p.partyName || "Неразпозната фирма"} {p.number && <span className="text-slate-500">· № {p.number}</span>}</p>
                        <p className="text-sm text-slate-600">{p.date ? p.date.split("-").reverse().join(".") : "без дата"} · {it.scan?.currency && it.scan.currency !== "EUR" ? fmtCur(it.scan.total || net, it.scan.currency) : it.scan?.total ? money(it.scan.total) : money(net)} {it.scan?.total ? "общо" : "без ДДС"}</p>
                      </>
                    ) : <p className="truncate font-medium">{it.name}</p>}
                    {it.status === "reading" && <p className="text-sm text-slate-500">Разчитам…</p>}
                    {it.status === "inbox" && <p className="text-sm text-slate-600">{it.msg}</p>}
                    {it.status === "error" && <p className="text-sm text-rose-700">{it.msg}</p>}
                    {it.status === "saved" && <p className="text-sm text-emerald-700">Записана и осчетоводена. <Link href={`/invoices/${it.id}`} className="font-medium underline">Фактура {it.number}</Link>{it.kind === "in" ? " · следва: платете я до падежа." : " · следва: проследете плащането от клиента."}</p>}
                    {it.status === "ready" && it.msg && <p className="text-sm text-rose-700">{it.msg}</p>}
                    {it.status === "ready" && it.scan?.warnings.map((w, i) => <p key={i} className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}
                  </div>
                  {it.status === "ready" && (
                    <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                      <select aria-label="Вид" value={it.kind} onChange={(e) => upd(it.key, { kind: e.target.value as "out" | "in" })} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-slate-200">
                        <option value="out">Продажба</option><option value="in">Покупка</option>
                      </select>
                      <button type="button" onClick={() => save(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"><Check size={14} />Запиши</button>
                      <button type="button" aria-label="Махни" onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500"><Sparkles size={13} />Проверете фирмата и сумата преди „Запиши“. За по-сложни фактури използвайте <Link href="/invoices/scan" className="underline">подробното разчитане</Link>.</p>
        </div>
      )}
    </div>
  );
}
