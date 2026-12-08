"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Receipt, ArrowDownLeft, ArrowUpRight, Check, FileStack, FileUp, Inbox, Loader2, Pencil, RotateCcw, SkipForward, Sparkles, X } from "lucide-react";
import type { ScanResult } from "@/lib/actions";
import type { FiscalScan } from "@/lib/scan";
import { quickSaveFiscal } from "@/lib/fiscal-actions";
import { fiscalTotals } from "@/lib/fiscal";
import { quickSaveInvoice, sendToAccountant } from "@/lib/simple-actions";
import { money } from "@/lib/format";
import { fmtCur } from "@/lib/fx";
import { groupPages, makePool, pagesLabel, pdfPageCount, pdfPages } from "@/lib/pdf-pages";
import { pageImage, scanImages } from "@/lib/pdf-thumb";
import DateInput from "@/components/DateInput";

type Ok = Extract<ScanResult, { ok: true }>;
type Res = ScanResult | FiscalScan;
const isFiscal = (r: Res): r is FiscalScan => r.ok && "fiscal" in r;
type Status = "queued" | "reading" | "ready" | "saving" | "saved" | "inbox" | "error" | "skipped";
type Item = {
  key: string; name: string; status: Status;
  batch?: string; pages?: number[]; // при многостраничен PDF: кой файл и кои страници
  scan?: Ok; fiscal?: FiscalScan; kind?: "out" | "in"; msg?: string; code?: string; id?: number; number?: string; editing?: boolean;
  thumb?: string; preview?: boolean; // миниатюра на (първата) страница и дали е отворен големият изглед
};
/** Какво да се покаже като превю: страници от PDF или снимка. */
type View = { pdf: ArrayBuffer; pages: number[]; img?: undefined } | { img: string; pdf?: undefined; pages?: undefined };
type Batch = { key: string; name: string; pages: number; done: number; merging: boolean };
type Src = { blob: Blob; name: string; page?: number; pages?: number; batch?: string };

const LIMIT = 4; // страници, които се четат едновременно
const MAX_PREVIEW = 10; // страници в големия изглед

/** Големият изглед на документа: страниците една под друга, за да се сравнят с разчетеното. */
function Preview({ pdf, pages, img }: View) {
  const [urls, setUrls] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const pagesKey = pages?.join(",") ?? "";
  useEffect(() => {
    if (!pdf) return;
    let live = true;
    setUrls(null); setFailed(false);
    Promise.all(pagesKey.split(",").map(Number).slice(0, MAX_PREVIEW).map((p) => pageImage(pdf, p, 1400)))
      .then((u) => { if (live) setUrls(u); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [pdf, pagesKey]);
  const shown = img ? [img] : urls;
  return (
    <div className="mt-3 max-h-[80vh] space-y-2 overflow-auto rounded-lg bg-slate-100 p-2">
      {failed ? <p className="p-3 text-sm text-slate-600">Страницата не може да се покаже.</p>
        : !shown ? <p className="flex items-center gap-2 p-3 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />Зареждам документа…</p>
        : shown.map((u, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={u} alt={pages ? `Страница ${pages[i]}` : "Документ"} className="mx-auto w-full max-w-3xl rounded bg-white shadow-sm" />
        ))}
      {pages && pages.length > MAX_PREVIEW && <p className="text-center text-xs text-slate-500">Показани са първите {MAX_PREVIEW} от {pages.length} страници.</p>}
    </div>
  );
}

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

/** Разчитане през обикновена заявка: така няколко страници се четат едновременно. */
async function readOne(s: Src): Promise<Res> {
  const fd = new FormData();
  fd.append("file", new File([s.blob], s.name, { type: s.blob.type }));
  if (s.page && s.pages) { fd.append("page", String(s.page)); fd.append("pages", String(s.pages)); }
  if (s.blob.type === "application/pdf") {
    // сканиран PDF: страниците отиват и като картини в пълен размер, за да се чете дребният текст
    const pics = await scanImages(s.blob).catch(() => []);
    pics.forEach((b, i) => fd.append("image", new File([b], `str${i + 1}.jpg`, { type: "image/jpeg" })));
  }
  try {
    const res = await fetch("/invoices/scan/read", { method: "POST", body: fd });
    const j = (await res.json().catch(() => null)) as Res | null;
    if (j) return j;
    return { ok: false, code: "failed", message: res.status === 413 ? "Файлът е твърде голям." : res.redirected ? "Изтекла е сесията. Влезте отново." : `Сървърът върна грешка (${res.status}).` };
  } catch { return { ok: false, code: "failed", message: "Връзката прекъсна. Опитайте пак." }; }
}

const eur = (s: string) => Math.round((parseFloat(String(s).replace(",", ".")) || 0) * 100);
const base = (n: string) => n.replace(/\.pdf$/i, "");

/** Качване на много фактури наведнъж (и PDF с много фактури): програмата ги разчита, вие само потвърждавате. */
export default function Uploader() {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [drag, setDrag] = useState(false);
  const [hint, setHint] = useState<"auto" | "out" | "in">("auto");
  const pool = useRef(makePool(LIMIT));
  const thumbPool = useRef(makePool(2));
  const views = useRef(new Map<string, View>()); // превю на отделните файлове (при многостраничен PDF идва от pdfs)
  const srcs = useRef(new Map<string, Src>()); // какво е изпратено за всеки ред (за „Опитай пак“ и „Към счетоводителя“)
  const pdfs = useRef(new Map<string, { bytes: ArrayBuffer; file: File; reads: Map<number, Res> }>());
  const hintRef = useRef(hint); hintRef.current = hint;
  const upd = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const updB = (key: string, p: (b: Batch) => Partial<Batch>) => setBatches((bs) => bs.map((b) => (b.key === key ? { ...b, ...p(b) } : b)));
  const newKey = () => `${Date.now()}-${Math.random()}`;

  /** Миниатюра на страница, по две едновременно, за да не пречи на разчитането. */
  const thumb = (key: string, bytes: ArrayBuffer, page: number) =>
    thumbPool.current(async () => { try { upd(key, { thumb: await pageImage(bytes, page, 160) }); } catch { /* без миниатюра */ } });
  const viewOf = (it: Item): View | undefined => {
    if (it.batch && it.pages) { const rec = pdfs.current.get(it.batch); return rec ? { pdf: rec.bytes, pages: it.pages } : undefined; }
    return views.current.get(it.key);
  };

  const apply = (key: string, r: Res, single: boolean) => {
    const h = hintRef.current;
    if (isFiscal(r)) upd(key, { status: "ready", fiscal: r, scan: undefined, kind: undefined, msg: undefined, code: undefined });
    else if (r.ok) {
      // видът идва от документа (чия фирма е получател), дори да е избрано друго: изборът горе лесно се забравя
      const warn = h !== "auto" && h !== r.kind
        ? [`Избрали сте „${h === "out" ? "Продажби" : "Покупки"}“, но по документа това е ${r.kind === "in" ? "покупка: вашата фирма е получател" : "продажба: вашата фирма е доставчик"}. Записвам я като ${r.kind === "in" ? "покупка" : "продажба"}; ако не е така, сменете вида вдясно.`]
        : [];
      upd(key, { status: "ready", scan: { ...r, warnings: [...warn, ...r.warnings] }, kind: r.kind, msg: undefined, code: undefined });
    }
    else if (r.code === "notinvoice" && !single) upd(key, { status: "skipped", msg: r.message, code: r.code });
    else upd(key, { status: "error", msg: r.message, code: r.code });
  };

  /** Отделна снимка или едностраничен PDF: както досега, при неуспех файлът отива при счетоводителя. */
  function queueSingle(key: string, s: Src, original: File) {
    pool.current(async () => {
      upd(key, { status: "reading" });
      const r = await readOne(s);
      if (r.ok || r.code === "denied") { apply(key, r, true); return; }
      const sent = await toAccountant(original, `${r.message}`);
      upd(key, sent.ok ? { status: "inbox", msg: r.code === "nokey" ? "Автоматичното разчитане не е включено, затова документът е изпратен на счетоводителя." : `${r.message} Документът е изпратен на счетоводителя.` } : { status: "error", msg: sent.err, code: r.code });
    });
  }

  async function toAccountant(f: Blob | File, why: string, name?: string) {
    const fd = new FormData();
    fd.append("file", f instanceof File ? f : new File([f], name ?? "dokument.pdf", { type: f.type }));
    const h = hintRef.current;
    fd.append("note", (h === "out" ? "Приход (продажба)" : h === "in" ? "Разход (покупка)" : "Документ от опростения екран") + (why ? ` · ${why}` : ""));
    return sendToAccountant(fd).catch(() => ({ ok: false, err: "Неуспешно качване." }));
  }

  async function handle(files: FileList | File[]) {
    for (const f of Array.from(files).filter((x) => x.size)) {
      const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
      const bytes = isPdf ? await f.arrayBuffer() : null;
      const n = bytes ? await pdfPageCount(bytes.slice(0)) : 0;
      if (!bytes || n < 2) {
        const key = newKey();
        const blob = isPdf ? f : await shrink(f);
        const s: Src = { blob, name: blob instanceof File ? blob.name : f.name };
        srcs.current.set(key, s);
        const img = isPdf ? undefined : URL.createObjectURL(f);
        if (img) views.current.set(key, { img });
        else if (bytes && n === 1) views.current.set(key, { pdf: bytes, pages: [1] });
        setItems((xs) => [{ key, name: f.name, status: "queued", thumb: img }, ...xs]);
        if (bytes && n === 1) thumb(key, bytes, 1);
        queueSingle(key, s, f);
        continue;
      }
      // многостраничен PDF: всяка страница се чете отделно и едновременно с другите
      const batch = newKey();
      pdfs.current.set(batch, { bytes, file: f, reads: new Map() });
      const fresh: Item[] = Array.from({ length: n }, (_, i) => ({ key: `${batch}-${i + 1}`, name: f.name, status: "queued", batch, pages: [i + 1] }));
      setBatches((bs) => [{ key: batch, name: f.name, pages: n, done: 0, merging: false }, ...bs]);
      setItems((xs) => [...fresh, ...xs]);
      for (let p = 1; p <= n; p++) thumb(`${batch}-${p}`, bytes, p);
      for (let p = 1; p <= n; p++) {
        const key = `${batch}-${p}`;
        pool.current(async () => {
          upd(key, { status: "reading" });
          let r: Res;
          try {
            const blob = await pdfPages(bytes.slice(0), [p]);
            const s: Src = { blob, name: `${base(f.name)}-str${p}.pdf`, page: p, pages: n, batch };
            srcs.current.set(key, s);
            r = await readOne(s);
          } catch { r = { ok: false, code: "failed", message: "Страницата не можа да бъде отделена от файла." }; }
          apply(key, r, false);
          const rec = pdfs.current.get(batch)!;
          rec.reads.set(p, r);
          updB(batch, (b) => ({ done: b.done + 1 }));
          if (rec.reads.size === n) await finish(batch);
        });
      }
    }
  }

  /** След като са прочетени всички страници: фактура на няколко страници се събира в един документ и се чете цяла. */
  async function finish(batch: string) {
    const rec = pdfs.current.get(batch)!;
    const all = [...rec.reads.values()];
    // няма ключ за разпознаване: целият файл отива при счетоводителя веднъж, а не по страници
    if (all.every((r) => !r.ok && r.code === "nokey")) {
      const sent = await toAccountant(rec.file, "");
      views.current.set(batch, { pdf: rec.bytes, pages: Array.from({ length: rec.reads.size }, (_, i) => i + 1) });
      thumb(batch, rec.bytes, 1);
      setItems((xs) => [{ key: batch, name: rec.file.name, status: sent.ok ? "inbox" : "error", msg: sent.ok ? "Автоматичното разчитане не е включено, затова документът е изпратен на счетоводителя." : sent.err }, ...xs.filter((x) => x.batch !== batch)]);
      setBatches((bs) => bs.filter((b) => b.key !== batch));
      return;
    }
    // отчет от касов апарат на няколко страници: страниците от същото устройство вървят заедно
    const groups = groupPages([...rec.reads.entries()].map(([page, r]) => isFiscal(r)
      ? { page, ok: true, number: `ФУ ${r.fiscal.device || "?"}`, party: "" }
      : { page, ok: r.ok, continuation: r.ok && r.continuation, number: r.ok ? r.prefill.number : "", party: r.ok ? r.prefill.eik || r.prefill.partyName : "" })).filter((g) => g.length > 1);
    if (!groups.length) return;
    updB(batch, () => ({ merging: true }));
    await Promise.all(groups.map(async (g) => {
      const key = `${batch}-${g[0]}`;
      const rest = new Set(g.slice(1).map((p) => `${batch}-${p}`));
      setItems((xs) => xs.filter((x) => !rest.has(x.key)).map((x) => (x.key === key ? { ...x, status: "reading", pages: g } : x)));
      let r: Res;
      try {
        const blob = await pdfPages(rec.bytes.slice(0), g);
        const s: Src = { blob, name: `${base(rec.file.name)}-${pagesLabel(g).replace(/\D+/g, "-").replace(/^-|-$/g, "")}.pdf`, batch };
        srcs.current.set(key, s);
        r = await readOne(s);
      } catch { r = { ok: false, code: "failed", message: "Страниците не можаха да бъдат събрани." }; }
      const first = rec.reads.get(g[0])!;
      if (!r.ok && first.ok) r = { ...first, warnings: [`Документът е на ${g.length} страници, но не успях да я прочета цяла (${r.message}). Данните са от първата страница: проверете сумите.`, ...first.warnings] };
      apply(key, r, false);
    }));
    updB(batch, () => ({ merging: false }));
  }

  function retry(it: Item) {
    const s = srcs.current.get(it.key);
    if (!s) return;
    upd(it.key, { status: "queued", msg: undefined });
    pool.current(async () => { upd(it.key, { status: "reading" }); apply(it.key, await readOne(s), !it.batch); });
  }

  async function sendPage(it: Item) {
    const s = srcs.current.get(it.key);
    if (!s) return;
    upd(it.key, { status: "saving" });
    const r = await toAccountant(s.blob, it.pages ? `${it.name}, ${pagesLabel(it.pages)}` : "", s.name);
    upd(it.key, r.ok ? { status: "inbox", msg: "Изпратено на счетоводителя." } : { status: "error", msg: r.err });
  }

  async function save(it: Item) {
    if (it.fiscal) {
      upd(it.key, { status: "saving", editing: false });
      const r = await quickSaveFiscal(it.fiscal.fiscal, it.fiscal.scanFile).catch(() => ({ ok: false as const, err: "Връзката прекъсна." }));
      upd(it.key, r.ok ? { status: "saved", id: r.id } : { status: "ready", msg: r.err });
      return;
    }
    if (!it.scan || !it.kind) return;
    upd(it.key, { status: "saving", editing: false });
    const r = await quickSaveInvoice({ kind: it.kind, prefill: it.scan.prefill, scanFile: it.scan.scanFile }).catch(() => ({ ok: false as const, err: "Връзката прекъсна." }));
    upd(it.key, r.ok ? { status: "saved", id: r.id, number: r.number } : { status: "ready", msg: r.err });
  }

  /** Промяна на разчетените данни преди записа. */
  function edit(it: Item, p: Partial<Ok["prefill"]>) {
    if (!it.scan) return;
    const prefill = { ...it.scan.prefill, ...p };
    if ("partyName" in p || "eik" in p) prefill.partyId = ""; // при запис фирмата се търси по ЕИК, иначе се създава
    const total = Math.round(eur(prefill.price) * (1 + (parseFloat(prefill.rate) || 0) / 100));
    upd(it.key, { scan: { ...it.scan, prefill, total }, msg: undefined });
  }

  /** Промяна на разчетения отчет от касов апарат. */
  function editFiscal(it: Item, p: Partial<FiscalScan["fiscal"]>, card?: number) {
    if (!it.fiscal) return;
    const f = { ...it.fiscal.fiscal, ...p };
    if (card !== undefined) f.amounts = { ...f.amounts, card };
    // предупреждението за началото на периода вече не важи, ако датата е поправена
    const warnings = "dateFrom" in p ? it.fiscal.warnings.filter((w) => !w.startsWith("Периодът започва")) : it.fiscal.warnings;
    upd(it.key, { fiscal: { ...it.fiscal, fiscal: f, warnings }, msg: undefined });
  }

  const remove = (key: string) => setItems((xs) => xs.filter((x) => x.key !== key));
  const ready = items.filter((i) => i.status === "ready");
  const busy = items.some((i) => i.status === "queued" || i.status === "reading");
  const field = "h-9 w-full rounded-lg bg-white px-2 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-400";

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
        <span className="text-sm text-slate-500">PDF или снимки, по няколко наведнъж. PDF с много фактури се чете страница по страница. На телефона може и направо с камерата.</span>
      </button>
      <input ref={input} type="file" multiple accept="application/pdf,image/*" className="hidden" onChange={(e) => { if (e.target.files) handle(e.target.files); e.target.value = ""; }} />

      {batches.length > 0 && (
        <div className="mt-4 space-y-2">
          {batches.map((b) => {
            const mine = items.filter((i) => i.batch === b.key);
            const found = mine.filter((i) => i.scan || i.fiscal || i.status === "saved").length;
            const skipped = mine.filter((i) => i.status === "skipped").length;
            const failed = mine.filter((i) => i.status === "error").length;
            const reading = b.done < b.pages;
            return (
              <div key={b.key} className="rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100">
                <div className="flex items-center gap-2">
                  <FileStack size={18} className="shrink-0 text-sky-700" />
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold">{b.name}</p>
                  {(reading || b.merging) && <Loader2 size={15} className="animate-spin text-sky-700" />}
                  {!reading && !b.merging && <button type="button" aria-label="Скрий" onClick={() => setBatches((bs) => bs.filter((x) => x.key !== b.key))} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:text-slate-700"><X size={14} /></button>}
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${Math.round((b.done / b.pages) * 100)}%` }} /></div>
                <p className="mt-1.5 text-sm text-slate-700">
                  {reading ? `Прочетени ${b.done} от ${b.pages} страници (по ${LIMIT} едновременно)…` : b.merging ? "Събирам фактурите, които са на няколко страници…" : `${b.pages} страници: намерени ${found} ${found === 1 ? "документ" : "документа"}`}
                  {!reading && skipped > 0 && ` · ${skipped} без фактура`}
                  {failed > 0 && <span className="text-rose-700"> · {failed} с грешка</span>}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {items.length > 0 && (
        <div className="mt-4 space-y-2">
          {ready.length > 1 && (
            <button type="button" onClick={() => ready.forEach(save)} className="mb-1 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Check size={16} />Запиши всички {ready.length}</button>
          )}
          {items.map((it) => {
            const p = it.scan?.prefill;
            const net = p ? (p.lines?.length ? p.lines.reduce((s, l) => s + eur(l.price) * (parseFloat(l.qty) || 1), 0) : eur(p.price)) : 0;
            const view = viewOf(it);
            const tone = (it.status === "error" ? "bg-rose-50 text-rose-600" : it.status === "skipped" ? "bg-slate-100 text-slate-400" : it.fiscal ? "bg-violet-50 text-violet-700" : it.kind === "out" ? "bg-emerald-50 text-emerald-700" : it.kind === "in" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500");
            const icon = it.status === "reading" || it.status === "saving" ? <Loader2 size={17} className="animate-spin" /> : it.status === "queued" ? <Loader2 size={17} className="opacity-40" /> : it.status === "inbox" ? <Inbox size={17} /> : it.status === "error" ? <AlertTriangle size={17} /> : it.status === "skipped" ? <SkipForward size={17} /> : it.fiscal ? <Receipt size={17} /> : it.kind === "out" ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />;
            const where = it.pages ? <span className="mr-1.5 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-slate-600">{pagesLabel(it.pages)}</span> : null;
            return (
              <div key={it.key} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
                <div className="flex items-start gap-3">
                  {it.thumb ? (
                    <button type="button" onClick={() => upd(it.key, { preview: !it.preview })} title={it.preview ? "Скрий документа" : "Виж документа"} aria-label={it.preview ? "Скрий документа" : "Виж документа"}
                      className={"relative h-16 w-12 shrink-0 overflow-hidden rounded-md bg-white ring-1 hover:ring-2 hover:ring-sky-400 " + (it.preview ? "ring-2 ring-sky-500" : "ring-slate-200")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.thumb} alt="" className="h-full w-full object-cover object-top" />
                      <span className={"absolute bottom-0 right-0 grid h-5 w-5 place-items-center rounded-tl-md [&>svg]:h-3 [&>svg]:w-3 " + tone}>{icon}</span>
                    </button>
                  ) : (
                    <span className={"grid h-9 w-9 shrink-0 place-items-center rounded-lg " + tone}>
                      {icon}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {it.fiscal ? (() => {
                      const f = it.fiscal.fiscal, t = fiscalTotals(f.amounts), d = (x: string) => (x ? x.split("-").reverse().join(".") : "?");
                      return (
                        <>
                          <p className="truncate font-medium">{where}Отчет от касов апарат {f.device && <span className="text-slate-500">· ФУ {f.device}</span>}</p>
                          <p className="text-sm text-slate-600">{d(f.dateFrom)} – {d(f.dateTo)} · {money(t.total)} с ДДС (ДДС {money(t.vat)}){f.firstBlock && ` · блокове ${f.firstBlock}–${f.lastBlock}`}</p>
                        </>
                      );
                    })() : p ? (
                      <>
                        <p className="truncate font-medium">{where}{p.partyName || "Неразпозната фирма"} {p.number && <span className="text-slate-500">· № {p.number}</span>}</p>
                        <p className="text-sm text-slate-600">{p.date ? p.date.split("-").reverse().join(".") : "без дата"} · {it.scan?.currency && it.scan.currency !== "EUR" ? fmtCur(it.scan.total || net, it.scan.currency) : it.scan?.total ? money(it.scan.total) : money(net)} {it.scan?.total ? "общо" : "без ДДС"}</p>
                      </>
                    ) : <p className="truncate font-medium">{where}{it.name}</p>}
                    {it.status === "queued" && <p className="text-sm text-slate-500">Чака ред…</p>}
                    {it.status === "reading" && <p className="text-sm text-slate-500">{it.pages && it.pages.length > 1 ? "Фактурата е на няколко страници, чета ги заедно…" : "Разчитам…"}</p>}
                    {it.status === "skipped" && <p className="text-sm text-slate-500">{it.msg} Нищо не се записва.</p>}
                    {it.status === "inbox" && <p className="text-sm text-slate-600">{it.msg}</p>}
                    {it.status === "error" && <p className="text-sm text-rose-700">{it.msg}</p>}
                    {it.status === "saved" && it.fiscal && <p className="text-sm text-emerald-700">Записан и осчетоводен: продажбите са в касата и в дневника за продажби. <Link href={`/vat/fiscal/${it.id}`} className="font-medium underline">Отвори отчета</Link></p>}
                    {it.status === "ready" && it.fiscal?.warnings.map((w, i) => <p key={i} className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}
                    {it.status === "ready" && it.editing && it.fiscal && (
                      <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-3">
                        <label className="text-xs text-slate-600">От дата<DateInput value={it.fiscal.fiscal.dateFrom} onChange={(e) => editFiscal(it, { dateFrom: e.target.value })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">До дата<DateInput value={it.fiscal.fiscal.dateTo} onChange={(e) => editFiscal(it, { dateTo: e.target.value })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">ФУ №<input value={it.fiscal.fiscal.device} onChange={(e) => editFiscal(it, { device: e.target.value.toUpperCase() })} className={field + " mt-0.5 font-mono"} /></label>
                        <label className="text-xs text-slate-600">Платено с карта (€)<input defaultValue={it.fiscal.fiscal.amounts.card ? (it.fiscal.fiscal.amounts.card / 100).toFixed(2) : ""} inputMode="decimal" onChange={(e) => editFiscal(it, {}, eur(e.target.value))} className={field + " mt-0.5 text-right"} /></label>
                        <p className="col-span-2 self-end text-xs text-slate-500">Сумите по групи, сторното и продажбите по фактури се променят след записа, в <b>ДДС → Отчети от касов апарат</b>.</p>
                      </div>
                    )}
                    {it.status === "saved" && !it.fiscal && <p className="text-sm text-emerald-700">Записана и осчетоводена. <Link href={`/invoices/${it.id}`} className="font-medium underline">Фактура {it.number}</Link>{it.kind === "in" ? " · следва: платете я до падежа." : " · следва: проследете плащането от клиента."}</p>}
                    {it.status === "ready" && it.msg && <p className="text-sm text-rose-700">{it.msg}</p>}
                    {it.status === "ready" && it.scan?.continuation && !(it.pages && it.pages.length > 1) && <p className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Изглежда продължение на предишна страница. Ако е част от друга фактура, махнете този ред.</p>}
                    {it.status === "ready" && it.scan?.warnings.map((w, i) => <p key={i} className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}
                    {it.status === "ready" && it.editing && p && (
                      <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-3">
                        <label className="col-span-2 text-xs text-slate-600">Фирма<input value={p.partyName} onChange={(e) => edit(it, { partyName: e.target.value })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">ЕИК<input value={p.eik} inputMode="numeric" onChange={(e) => edit(it, { eik: e.target.value.replace(/\s/g, "") })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">Номер<input value={p.number} onChange={(e) => edit(it, { number: e.target.value })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">Дата<DateInput value={p.date} onChange={(e) => edit(it, { date: e.target.value, due: p.due && p.due >= e.target.value ? p.due : e.target.value })} className={field + " mt-0.5"} /></label>
                        <label className="text-xs text-slate-600">Сума без ДДС{it.scan?.currency && it.scan.currency !== "EUR" ? ` (${it.scan.currency})` : " (€)"}<input value={p.price} inputMode="decimal" onChange={(e) => edit(it, { price: e.target.value.replace(",", ".") })} className={field + " mt-0.5 text-right"} /></label>
                        <label className="text-xs text-slate-600">ДДС<select value={p.rate} onChange={(e) => edit(it, { rate: e.target.value })} className={field + " mt-0.5"}><option value="20">20%</option><option value="9">9%</option><option value="0">0%</option></select></label>
                        <label className="col-span-2 text-xs text-slate-600 sm:col-span-3">Описание<input value={p.description} onChange={(e) => edit(it, { description: e.target.value })} className={field + " mt-0.5"} /></label>
                      </div>
                    )}
                  </div>
                  {it.status === "ready" && (
                    <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                      {!it.fiscal && <select aria-label="Вид" value={it.kind} onChange={(e) => upd(it.key, { kind: e.target.value as "out" | "in" })} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-slate-200">
                        <option value="out">Продажба</option><option value="in">Покупка</option>
                      </select>}
                      <button type="button" onClick={() => save(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"><Check size={14} />Запиши</button>
                      <button type="button" aria-label="Промени" title="Промени" onClick={() => upd(it.key, { editing: !it.editing, preview: it.editing ? it.preview : true })} className={"grid h-9 w-9 place-items-center rounded-lg ring-1 ring-slate-200 hover:text-slate-700 " + (it.editing ? "bg-sky-50 text-sky-700" : "text-slate-400")}><Pencil size={14} /></button>
                      <button type="button" aria-label="Махни" title="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                  {it.status === "error" && it.code !== "denied" && srcs.current.has(it.key) && (
                    <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                      <button type="button" onClick={() => retry(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"><RotateCcw size={14} />Опитай пак</button>
                      <button type="button" onClick={() => sendPage(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><Inbox size={14} />Към счетоводителя</button>
                      <button type="button" aria-label="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                  {(it.status === "skipped" || (it.status === "error" && !srcs.current.has(it.key))) && (
                    <button type="button" aria-label="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                  )}
                </div>
                {it.preview && view && <Preview {...view} />}
              </div>
            );
          })}
          <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500"><Sparkles size={13} />{busy ? "Докато се чете, може да записвате готовите. " : ""}Проверете фирмата и сумата преди „Запиши“ (молив = промяна). За по-сложни фактури използвайте <Link href="/invoices/scan" className="underline">подробното разчитане</Link>.</p>
        </div>
      )}
    </div>
  );
}
