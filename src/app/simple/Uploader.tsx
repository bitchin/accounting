"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, Receipt, ArrowDownLeft, ArrowUpRight, Check, FileStack, FileUp, Inbox, Loader2, Pencil, RotateCcw, SkipForward, Sparkles, X } from "lucide-react";
import type { ScanResult } from "@/lib/actions";
import type { FiscalScan } from "@/lib/scan";
import { quickSaveFiscal } from "@/lib/fiscal-actions";
import { fiscalTotals } from "@/lib/fiscal";
import { dropScans, knownPages, partySuggestions, pendingScans, quickSaveInvoice, saveDraft, sendToAccountant, stashScan, type Draft, type KnownPage } from "@/lib/simple-actions";
import { pdfPageFingerprints, sha } from "@/lib/pdf-fp";
import { money } from "@/lib/format";
import { fmtCur } from "@/lib/fx";
import { fullPage, groupPages, halves, imageHalves, makePool, pagesLabel, pdfPageCount, pdfPages, renderPdfPage } from "@/lib/pdf-pages";
import DateInput from "@/components/DateInput";
import LinkedText from "@/components/LinkedText";

type Ok = Extract<ScanResult, { ok: true }>;
type Res = ScanResult | FiscalScan;
const isFiscal = (r: Res): r is FiscalScan => r.ok && "fiscal" in r;
type Status = "queued" | "reading" | "ready" | "saving" | "saved" | "inbox" | "error" | "skipped" | "known";
type Item = {
  key: string; name: string; status: Status;
  batch?: string; pages?: number[]; // при многостраничен PDF: кой файл и кои страници
  scan?: Ok; fiscal?: FiscalScan; kind?: "out" | "in"; msg?: string; code?: string; id?: number; number?: string; editing?: boolean;
  at?: string; // кога е качен (за документите, останали от предишно качване)
  knownHref?: string; known?: "saved" | "pending" | "dup"; // вече качена страница или вече въведен документ
};
type Batch = { key: string; name: string; pages: number; done: number; merging: boolean; known?: number; pending?: number };
type Src = { blob: Blob; name: string; page?: number; pages?: number; batch?: string; tiles?: Blob[]; views?: Blob[]; main?: Blob };

const LIMIT = 4; // страници, които се четат едновременно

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
  if (s.main) fd.append("main", new File([s.main], "stranica.jpg", { type: "image/jpeg" }));
  (s.tiles ?? []).forEach((t, i) => fd.append("img", new File([t], `chast-${i + 1}.jpg`, { type: "image/jpeg" })));
  if (s.page && s.pages) { fd.append("page", String(s.page)); fd.append("pages", String(s.pages)); }
  try {
    const res = await fetch("/invoices/scan/read", { method: "POST", body: fd });
    const j = (await res.json().catch(() => null)) as Res | null;
    if (j) return j;
    return { ok: false, code: "failed", message: res.status === 413 ? "Файлът е твърде голям." : res.redirected ? "Изтекла е сесията. Влезте отново." : `Сървърът върна грешка (${res.status}).` };
  } catch { return { ok: false, code: "failed", message: "Връзката прекъсна. Опитайте пак." }; }
}

/** Увеличени половини на страница от PDF; празно, ако страницата не може да се нарисува. */
async function tilesOf(bytes: ArrayBuffer, page: number): Promise<{ tiles: Blob[]; view?: Blob; main?: Blob }> {
  const r = await renderPdfPage(bytes, page);
  if (!r) return { tiles: [] };
  const c = r.canvas;
  // картинка на страницата за прегледа (браузърите на телефона не показват PDF в прозорец)
  const view = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  // сканирана страница: за разчитане се праща картината вместо PDF (в PDF моделите я виждат в ниска резолюция)
  const main = r.hasText ? null : await fullPage(c);
  return { tiles: await halves(c), view: view ?? undefined, main: main ?? undefined };
}

const eur = (s: string) => Math.round((parseFloat(String(s).replace(",", ".")) || 0) * 100);
const base = (n: string) => n.replace(/\.pdf$/i, "");

type PartyOpt = { id: number; name: string; eik: string };
const norm = (s: string) => s.toLowerCase().replace(/["„“”']/g, "").replace(/\s+/g, " ").trim();

/** Поле „Фирма“ с подсказки от вече въведените контрагенти (по име или ЕИК). */
function PartyField({ name, eik, partyId, parties, cls, onType, onPick }: {
  name: string; eik: string; partyId: string; parties: PartyOpt[]; cls: string;
  onType: (v: string) => void; onPick: (p: PartyOpt) => void;
}) {
  const [open, setOpen] = useState(false);
  const q = norm(name), digits = name.replace(/\D/g, "");
  const list = open && q ? parties.filter((p) => norm(p.name).includes(q) || (digits.length >= 3 && p.eik.startsWith(digits))).slice(0, 6) : [];
  // разчетеният ЕИК е на вече въведена фирма, но не е избрана
  const byEik = !partyId && eik ? parties.find((p) => p.eik && p.eik === eik.replace(/\D/g, "")) : undefined;
  return (
    <div className="relative">
      <input value={name} onChange={(e) => { onType(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Започнете да пишете име или ЕИК" autoComplete="off" className={cls + " mt-0.5"} />
      {partyId && <span className="pointer-events-none absolute right-2 top-[11px] rounded bg-emerald-50 px-1.5 text-[10px] font-semibold text-emerald-700">въведена</span>}
      {list.length > 0 && (
        <ul className="absolute left-0 right-0 z-10 mt-1 max-h-56 overflow-auto rounded-lg bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200">
          {list.map((p) => (
            <li key={p.id}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(p); setOpen(false); }} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-sky-50">
              <span className="truncate">{p.name}</span><span className="shrink-0 font-mono text-xs text-slate-500">{p.eik}</span></button></li>
          ))}
        </ul>
      )}
      {byEik && <button type="button" onClick={() => onPick(byEik)} className="mt-1 text-left text-xs text-sky-700 underline">ЕИК {byEik.eik} е на „{byEik.name}“: избери нея</button>}
    </div>
  );
}

/** Качване на много фактури наведнъж (и PDF с много фактури): програмата ги разчита, вие само потвърждавате. */
export default function Uploader() {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [drag, setDrag] = useState(false);
  const [hint, setHint] = useState<"auto" | "out" | "in">("auto");
  const [view, setView] = useState<string | null>(null); // ред, отворен за преглед до документа
  const [zoom, setZoom] = useState(false);
  const [parties, setParties] = useState<PartyOpt[]>([]);
  const partiesLoaded = useRef(false);
  // незаписани или още четени документи: браузърът пита, преди да се затвори или презареди страницата
  // (разчетените и неуспешните се пазят на сървъра и остават в списъка и след презареждане)
  const pending = items.some((i) => ["queued", "reading", "saving"].includes(i.status));
  useEffect(() => {
    if (!pending) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [pending]);
  // подсказките за контрагентите се зареждат веднъж, щом има какво да се преглежда
  useEffect(() => {
    if (partiesLoaded.current || !items.some((i) => i.status === "ready")) return;
    partiesLoaded.current = true;
    partySuggestions().then(setParties).catch(() => { partiesLoaded.current = false; });
  }, [items]);
  const pool = useRef(makePool(LIMIT));
  const srcs = useRef(new Map<string, Src>()); // какво е изпратено за всеки ред (за „Опитай пак“ и „Към счетоводителя“)
  const pdfs = useRef(new Map<string, { bytes: ArrayBuffer; file: File; reads: Map<number, Res>; pages?: number; finished?: boolean }>());
  const hintRef = useRef(hint); hintRef.current = hint;
  // файлът на сървъра за всеки ред: докато не е записан, стои в „Незаписани документи“; ненужните се махат оттам
  const fileOf = useRef(new Map<string, number>());
  const drop = (...ids: (number | undefined)[]) => { const l = ids.filter((x): x is number => !!x); if (l.length) dropScans(l).catch(() => {}); };
  const forget = (key: string) => { drop(fileOf.current.get(key)); fileOf.current.delete(key); };
  const persisted = useRef(new Map<string, string>());
  // незаписаните документи от предишни качвания се връщат в списъка такива, каквито са били оставени
  useEffect(() => {
    pendingScans().then((list) => {
      const back: Item[] = list.map((o) => {
        const d = o.draft, key = `f-${o.id}`;
        fileOf.current.set(key, o.id);
        return { key, name: d?.source || o.name, pages: d?.pages, at: o.at, status: d?.status ?? "error", kind: d?.kind, scan: d?.scan as Ok | undefined, fiscal: d?.fiscal as FiscalScan | undefined,
          msg: d ? d.msg : "Разчитането не е завършило.", code: d ? d.code : "failed" };
      });
      if (!back.length) return;
      for (const it of back) persisted.current.set(it.key, JSON.stringify({ source: it.name, pages: it.pages, status: it.status, msg: it.msg, code: it.code, kind: it.kind, scan: it.scan, fiscal: it.fiscal }));
      setItems((xs) => [...xs, ...back]);
      for (const o of list) restorePool.current(async () => { if (await loadSrc(`f-${o.id}`)) upd(`f-${o.id}`, {}); }); // прерисува реда с картинката

    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // всяка промяна (разчитане, поправка, грешка) се пази, за да не се губи (поотделно за всеки ред, малко след последната промяна)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    for (const it of items) {
      const id = fileOf.current.get(it.key);
      if (!id || !(it.status === "ready" || it.status === "error" || it.status === "skipped")) continue;
      const d: Draft = { source: it.name, pages: it.pages, status: it.status, msg: it.msg, code: it.code, kind: it.kind, scan: it.scan, fiscal: it.fiscal };
      const j = JSON.stringify(d);
      if (persisted.current.get(it.key) === j) continue;
      persisted.current.set(it.key, j);
      clearTimeout(timers.current.get(it.key));
      timers.current.set(it.key, setTimeout(() => { saveDraft(id, d).catch(() => persisted.current.delete(it.key)); }, 500));
    }
  }, [items]);
  const upd = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const updB = (key: string, p: (b: Batch) => Partial<Batch>) => setBatches((bs) => bs.map((b) => (b.key === key ? { ...b, ...p(b) } : b)));
  const newKey = () => `${Date.now()}-${Math.random()}`;

  const apply = (key: string, r: Res, single: boolean) => {
    const h = hintRef.current;
    const file = "scanFile" in r ? r.scanFile : undefined;
    const old = fileOf.current.get(key);
    if (old && old !== file) drop(old);
    if (file) fileOf.current.set(key, file); else fileOf.current.delete(key);
    if (isFiscal(r)) upd(key, { status: "ready", fiscal: r, scan: undefined, kind: undefined, msg: undefined, code: undefined });
    else if (r.ok && r.existingId) {
      // същият документ вече е въведен: не се записва втори път
      forget(key);
      upd(key, { status: "known", known: "dup", scan: r, kind: r.kind, knownHref: `/invoices/${r.existingId}`, msg: `Вече е въведен${r.prefill.number ? ` (№ ${r.prefill.number}${r.prefill.partyName ? ` от ${r.prefill.partyName}` : ""})` : ""}.`, code: undefined });
    }
    else if (r.ok) {
      // посоката се взема от самия документ (кой е издател и кой получател); изборът горе е само подсказка
      const mismatch = h !== "auto" && h !== r.kind;
      const scan = mismatch ? { ...r, warnings: [`Бяхте избрали „${h === "out" ? "Продажби" : "Покупки"}“, но по документа това е ${r.kind === "in" ? "покупка (вашата фирма е получател)" : "продажба (вашата фирма е издател)"}. Записва се като ${r.kind === "in" ? "покупка" : "продажба"}; сменете, ако е грешно.`, ...r.warnings] } : r;
      upd(key, { status: "ready", scan, kind: r.kind, msg: undefined, code: undefined });
    }
    else if (r.code === "notinvoice" && !single) upd(key, { status: "skipped", msg: r.message, code: r.code });
    else upd(key, { status: "error", msg: r.message, code: r.code });
  };

  /** Файлът на ред от предишно качване: взема се от сървъра при нужда (за картинката, „Опитай пак“, „Към счетоводителя“). */
  const restorePool = useRef(makePool(3));
  const loading = useRef(new Map<string, Promise<Src | undefined>>());
  function loadSrc(key: string): Promise<Src | undefined> {
    const have = srcs.current.get(key);
    if (have) return Promise.resolve(have);
    const id = fileOf.current.get(key);
    if (!id) return Promise.resolve(undefined);
    if (!loading.current.has(key)) loading.current.set(key, (async () => {
      const res = await fetch(`/attachments/${id}`).catch(() => null);
      if (!res?.ok) { loading.current.delete(key); return undefined; }
      const blob = await res.blob();
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "dokument");
      const s: Src = { blob: new File([blob], name, { type: blob.type }), name };
      await prepare(s).catch(() => {});
      srcs.current.set(key, s);
      return s;
    })());
    return loading.current.get(key)!;
  }

  /** Увеличени части и картинка за прегледа на файл, който се чете цял. */
  async function prepare(s: Src) {
    if (s.tiles) return;
    if (s.blob.type === "application/pdf") { const t = await tilesOf(await s.blob.arrayBuffer(), 1); s.tiles = t.tiles; s.views = t.view ? [t.view] : undefined; s.main = t.main; }
    else { s.tiles = await imageHalves(s.blob); s.views = [s.blob]; }
  }

  /** Отделна снимка или едностраничен PDF: както досега, при неуспех файлът отива при счетоводителя. */
  function queueSingle(key: string, s: Src, original: File) {
    pool.current(async () => {
      upd(key, { status: "reading" });
      await prepare(s);
      const r = await readOne(s);
      // неуспешното разчитане остава в списъка: може да се опита пак, да се попълни на ръка или да се прати на счетоводителя
      if (r.ok || r.code !== "nokey") { apply(key, r, true); return; }
      const sent = await toAccountant(original, `${r.message}`);
      if (sent.ok) drop(r.scanFile);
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

  const knownMsg = (k: KnownPage) => (k.state === "saved" ? `Вече е записана: ${k.label}.` : "Тази страница вече е качена и чака преглед в списъка.");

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
        // същият файл вече е качван: не се чете пак (освен ако не поискате)
        const fp = isPdf ? (await pdfPageFingerprints(bytes!.slice(0)))[0] ?? await sha(bytes!.slice(0)) : await sha(await blob.arrayBuffer());
        const k = (await knownPages([fp]).catch(() => ({} as Record<string, KnownPage>)))[fp];
        if (k) { setItems((xs) => [{ key, name: f.name, status: "known", known: k.state, knownHref: k.href || undefined, msg: knownMsg(k) }, ...xs]); continue; }
        setItems((xs) => [{ key, name: f.name, status: "queued" }, ...xs]);
        queueSingle(key, s, f);
        continue;
      }
      // многостраничен PDF: всяка страница се чете отделно и едновременно с другите; вече качените страници се прескачат
      const batch = newKey();
      const rec = { bytes, file: f, reads: new Map<number, Res>(), pages: n, finished: false };
      pdfs.current.set(batch, rec);
      const fps = await pdfPageFingerprints(bytes.slice(0));
      const known = fps.length === n ? await knownPages(fps).catch(() => ({} as Record<string, KnownPage>)) : {};
      const fresh: Item[] = Array.from({ length: n }, (_, i) => {
        const k = known[fps[i]];
        return k ? { key: `${batch}-${i + 1}`, name: f.name, status: "known", batch, pages: [i + 1], known: k.state, knownHref: k.href || undefined, msg: knownMsg(k) }
          : { key: `${batch}-${i + 1}`, name: f.name, status: "queued", batch, pages: [i + 1] };
      });
      const skip = fresh.filter((x) => x.status === "known").length;
      for (const x of fresh) if (x.status === "known") rec.reads.set(x.pages![0], { ok: false, code: "known", message: x.msg ?? "" });
      // чакащите вече са в списъка по-долу: не се показват втори път, само се броят
      const pendingN = fresh.filter((x) => x.known === "pending").length;
      setBatches((bs) => [{ key: batch, name: f.name, pages: n, done: skip, merging: false, known: skip - pendingN, pending: pendingN }, ...bs]);
      setItems((xs) => [...fresh.filter((x) => x.known !== "pending"), ...xs]);
      for (const x of fresh) if (x.status !== "known") readPage(batch, x.pages![0]);
      if (skip === n) { rec.finished = true; }
    }
  }

  /** Една страница от многостраничен PDF. */
  function readPage(batch: string, p: number) {
    const rec = pdfs.current.get(batch)!;
    const key = `${batch}-${p}`;
    pool.current(async () => {
      upd(key, { status: "reading" });
      let r: Res;
      try {
        const pages = rec.pages ?? 0;
        const [blob, t] = await Promise.all([pdfPages(rec.bytes.slice(0), [p]), tilesOf(rec.bytes, p)]);
        const s: Src = { blob, name: `${base(rec.file.name)}-str${p}.pdf`, page: p, pages, batch, tiles: t.tiles, views: t.view ? [t.view] : undefined, main: t.main };
        srcs.current.set(key, s);
        r = await readOne(s);
      } catch { r = { ok: false, code: "failed", message: "Страницата не можа да бъде отделена от файла." }; }
      apply(key, r, false);
      const prev = rec.reads.get(p);
      const wasKnown = !!prev && !prev.ok && prev.code === "known"; // „Прочети все пак“: страницата вече е броена
      rec.reads.set(p, r);
      if (!rec.finished && !wasKnown) {
        updB(batch, (b) => ({ done: b.done + 1 }));
        if (rec.reads.size === rec.pages) { rec.finished = true; await finish(batch); }
      }
    });
  }

  /** Вече качена страница или файл: все пак да се прочете. */
  function readAnyway(it: Item) {
    if (it.batch && it.pages?.length === 1) { upd(it.key, { status: "queued", known: undefined, knownHref: undefined, msg: undefined }); readPage(it.batch, it.pages[0]); return; }
    const s = srcs.current.get(it.key);
    if (!s) return;
    upd(it.key, { status: "queued", known: undefined, knownHref: undefined, msg: undefined });
    queueSingle(it.key, s, s.blob instanceof File ? s.blob : new File([s.blob], s.name, { type: s.blob.type }));
  }

  /** След като са прочетени всички страници: фактура на няколко страници се събира в един документ и се чете цяла. */
  async function finish(batch: string) {
    const rec = pdfs.current.get(batch)!;
    const all = [...rec.reads.values()];
    // няма ключ за разпознаване: целият файл отива при счетоводителя веднъж, а не по страници
    if (all.every((r) => !r.ok && r.code === "nokey")) {
      const sent = await toAccountant(rec.file, "");
      if (sent.ok) for (let p = 1; p <= rec.reads.size; p++) forget(`${batch}-${p}`);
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
      rest.forEach(forget);
      setItems((xs) => xs.filter((x) => !rest.has(x.key)).map((x) => (x.key === key ? { ...x, status: "reading", pages: g } : x)));
      let r: Res;
      try {
        const blob = await pdfPages(rec.bytes.slice(0), g);
        // увеличени части на първата и последната страница (там са данните и сумите)
        const tiles = [...(srcs.current.get(key)?.tiles ?? []), ...(srcs.current.get(`${batch}-${g[g.length - 1]}`)?.tiles ?? [])];
        const views = g.flatMap((pg) => srcs.current.get(`${batch}-${pg}`)?.views ?? []);
        const s: Src = { views, blob, name: `${base(rec.file.name)}-${pagesLabel(g).replace(/\D+/g, "-").replace(/^-|-$/g, "")}.pdf`, batch, tiles };
        srcs.current.set(key, s);
        r = await readOne(s);
      } catch { r = { ok: false, code: "failed", message: "Страниците не можаха да бъдат събрани." }; }
      const first = rec.reads.get(g[0])!;
      if (!r.ok && first.ok) r = { ...first, warnings: [`Документът е на ${g.length} страници, но не успях да я прочета цяла (${r.message}). Данните са от първата страница: проверете сумите.`, ...first.warnings] };
      apply(key, r, false);
    }));
    updB(batch, () => ({ merging: false }));
  }

  /** Попълване на ръка, когато разчитането не е успяло: празни полета до документа. */
  function manual(it: Item) {
    const kind: "out" | "in" = hintRef.current === "out" ? "out" : "in";
    const scan: Ok = { ok: true, kind, total: 0, currency: "EUR", warnings: [], continuation: false, scanFile: fileOf.current.get(it.key),
      prefill: { partyId: "", partyName: "", eik: "", foreign: false, number: "", description: "", category: "other", price: "", date: "", due: "", rate: "20" } };
    upd(it.key, { status: "ready", scan, fiscal: undefined, kind, editing: true, msg: undefined, code: undefined });
    setView(it.key);
  }

  async function retry(it: Item) {
    const s = await loadSrc(it.key);
    if (!s) return;
    // цял PDF от предишно качване: чете се страница по страница като ново качване
    if (it.key.startsWith("f-") && !it.pages && s.blob.type === "application/pdf" && (await pdfPageCount((await s.blob.arrayBuffer()).slice(0))) > 1) {
      remove(it.key);
      await handle([s.blob instanceof File ? s.blob : new File([s.blob], s.name, { type: "application/pdf" })]);
      return;
    }
    upd(it.key, { status: "queued", msg: undefined });
    pool.current(async () => { upd(it.key, { status: "reading" }); apply(it.key, await readOne(s), !it.batch); });
  }

  async function sendPage(it: Item) {
    const s = await loadSrc(it.key);
    if (!s) return;
    upd(it.key, { status: "saving" });
    const r = await toAccountant(s.blob, it.pages ? `${it.name}, ${pagesLabel(it.pages)}` : "", s.name);
    if (r.ok) forget(it.key);
    upd(it.key, r.ok ? { status: "inbox", msg: "Изпратено на счетоводителя." } : { status: "error", msg: r.err });
  }

  async function save(it: Item) {
    if (it.fiscal) {
      upd(it.key, { status: "saving", editing: false });
      const r = await quickSaveFiscal(it.fiscal.fiscal, it.fiscal.scanFile).catch(() => ({ ok: false as const, err: "Връзката прекъсна." }));
      if (r.ok) fileOf.current.delete(it.key);
      upd(it.key, r.ok ? { status: "saved", id: r.id } : { status: "ready", msg: r.err });
      return;
    }
    if (!it.scan || !it.kind) return;
    if (Math.abs(eur(it.scan.prefill.price)) <= 0 && !it.scan.prefill.lines?.length) { upd(it.key, { editing: true, msg: "Сумата не е разчетена. Погледнете документа (бутон „Виж“) и я попълнете." }); return; }
    upd(it.key, { status: "saving", editing: false });
    let scanFile = it.scan.scanFile;
    const src = scanFile ? undefined : await loadSrc(it.key);
    if (!scanFile && src) {
      // попълнено на ръка: документът се прикача към фактурата
      const fd = new FormData();
      fd.append("file", new File([src.blob], src.name, { type: src.blob.type }));
      const st = await stashScan(fd).catch(() => null);
      if (st?.ok) { scanFile = st.id; fileOf.current.set(it.key, st.id); upd(it.key, { scan: { ...it.scan, scanFile } }); }
    }
    const r = await quickSaveInvoice({ kind: it.kind, prefill: it.scan.prefill, scanFile, docType: it.scan.docType, refInvoiceId: it.scan.refInvoiceId }).catch(() => ({ ok: false as const, err: "Връзката прекъсна." }));
    if (r.ok) fileOf.current.delete(it.key);
    upd(it.key, r.ok ? { status: "saved", id: r.id, number: r.number } : { status: "ready", msg: r.err });
  }

  /** Промяна на разчетените данни преди записа. */
  function edit(it: Item, p: Partial<Ok["prefill"]>) {
    if (!it.scan) return;
    const prefill = { ...it.scan.prefill, ...p };
    if (("partyName" in p || "eik" in p) && !("partyId" in p)) prefill.partyId = ""; // при запис фирмата се търси по ЕИК, иначе се създава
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

  const fiscalFields = (it: Item) => it.fiscal && (
    <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2">
      <label className="text-xs text-slate-600">От дата<DateInput value={it.fiscal.fiscal.dateFrom} onChange={(e) => editFiscal(it, { dateFrom: e.target.value })} className={field + " mt-0.5"} /></label>
      <label className="text-xs text-slate-600">До дата<DateInput value={it.fiscal.fiscal.dateTo} onChange={(e) => editFiscal(it, { dateTo: e.target.value })} className={field + " mt-0.5"} /></label>
      <label className="text-xs text-slate-600">ФУ №<input value={it.fiscal.fiscal.device} onChange={(e) => editFiscal(it, { device: e.target.value.toUpperCase() })} className={field + " mt-0.5 font-mono"} /></label>
      <label className="text-xs text-slate-600">Платено с карта (€)<input defaultValue={it.fiscal.fiscal.amounts.card ? (it.fiscal.fiscal.amounts.card / 100).toFixed(2) : ""} inputMode="decimal" onChange={(e) => editFiscal(it, {}, eur(e.target.value))} className={field + " mt-0.5 text-right"} /></label>
      <p className="col-span-2 text-xs text-slate-500">Сумите по групи, сторното и продажбите по фактури се променят след записа, в <b>ДДС → Отчети от касов апарат</b>.</p>
    </div>
  );
  const invoiceFields = (it: Item) => {
    const p = it.scan?.prefill;
    if (!p) return null;
    return (
      <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2">
        <div className="col-span-2 text-xs text-slate-600">Фирма
          <PartyField name={p.partyName} eik={p.eik} partyId={p.partyId} parties={parties} cls={field}
            onType={(v) => edit(it, { partyName: v })} onPick={(x) => edit(it, { partyId: String(x.id), partyName: x.name, eik: x.eik })} />
        </div>
        <label className="col-span-2 text-xs text-slate-600">Вид документ<select value={it.scan?.docType ?? "invoice"} onChange={(e) => it.scan && upd(it.key, { scan: { ...it.scan, docType: e.target.value as "invoice" | "credit" | "debit" } })} className={field + " mt-0.5"}><option value="invoice">Фактура</option><option value="credit">Кредитно известие (намалява сумата)</option><option value="debit">Дебитно известие (увеличава сумата)</option></select></label>
        <label className="text-xs text-slate-600">ЕИК<input value={p.eik} inputMode="numeric" onChange={(e) => edit(it, { eik: e.target.value.replace(/\s/g, "") })} className={field + " mt-0.5"} /></label>
        <label className="text-xs text-slate-600">Номер<input value={p.number} onChange={(e) => edit(it, { number: e.target.value })} className={field + " mt-0.5"} /></label>
        <label className="text-xs text-slate-600">Дата<DateInput value={p.date} onChange={(e) => edit(it, { date: e.target.value, due: p.due && p.due >= e.target.value ? p.due : e.target.value })} className={field + " mt-0.5"} /></label>
        <label className="text-xs text-slate-600">ДДС<select value={p.rate} onChange={(e) => edit(it, { rate: e.target.value })} className={field + " mt-0.5"}><option value="20">20%</option><option value="9">9%</option><option value="0">0%</option></select></label>
        <label className="col-span-2 text-xs text-slate-600">Сума без ДДС{it.scan?.currency && it.scan.currency !== "EUR" ? ` (${it.scan.currency})` : " (€)"}<input value={p.price} inputMode="decimal" onChange={(e) => edit(it, { price: e.target.value.replace(",", ".") })} className={field + " mt-0.5 text-right"} /></label>
        <label className="col-span-2 text-xs text-slate-600">Описание<input value={p.description} onChange={(e) => edit(it, { description: e.target.value })} className={field + " mt-0.5"} /></label>
      </div>
    );
  };

  /** Адрес за преглед на страницата/файла, от който е разчетен редът. */
  const urls = useRef(new WeakMap<Blob, string>());
  const u = (b: Blob) => { if (!urls.current.has(b)) urls.current.set(b, URL.createObjectURL(b)); return urls.current.get(b)!; };
  const urlOf = (key: string) => {
    const s = srcs.current.get(key);
    if (!s) return null;
    return { url: u(s.blob), pdf: s.blob.type === "application/pdf", views: (s.views ?? []).map(u) };
  };

  const remove = (key: string) => { forget(key); setItems((xs) => xs.filter((x) => x.key !== key)); };

  const ready = items.filter((i) => i.status === "ready");
  const busy = items.some((i) => i.status === "queued" || i.status === "reading");
  const field = "h-9 w-full rounded-lg bg-white px-2 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-400";

  return (
    <div>
      <div className="mb-3 inline-flex rounded-xl bg-slate-100 p-1 text-sm">
        {([["auto", "Програмата да разбере"], ["out", "Предимно продажби"], ["in", "Предимно покупки"]] as const).map(([k, l]) => (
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
            const known = b.known ?? 0;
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
                  {known > 0 && ` · ${known} вече записани`}
                  {(b.pending ?? 0) > 0 && ` · ${b.pending} вече чакат преглед по-долу`}
                  {known + (b.pending ?? 0) > 0 && " (не се четат пак)"}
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
            const where = it.pages ? <span className="mr-1.5 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-slate-600">{pagesLabel(it.pages)}</span> : null;
            return (
              <div key={it.key} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
                <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
                  {(() => {
                    const icon = it.status === "reading" || it.status === "saving" ? <Loader2 size={17} className="animate-spin" /> : it.status === "queued" ? <Loader2 size={17} className="opacity-40" /> : it.status === "inbox" ? <Inbox size={17} /> : it.status === "error" ? <AlertTriangle size={17} /> : it.status === "skipped" ? <SkipForward size={17} /> : it.status === "known" ? <Check size={17} /> : it.fiscal ? <Receipt size={17} /> : it.kind === "out" ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />;
                    const tone = it.status === "error" ? "bg-rose-50 text-rose-600" : it.status === "skipped" ? "bg-slate-100 text-slate-400" : it.status === "known" ? "bg-emerald-50 text-emerald-600" : it.fiscal ? "bg-violet-50 text-violet-700" : it.kind === "out" ? "bg-emerald-50 text-emerald-700" : it.kind === "in" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500";
                    const thumb = urlOf(it.key)?.views[0];
                    if (!thumb) return <span className={"grid h-9 w-9 shrink-0 place-items-center rounded-lg " + tone}>{icon}</span>;
                    return (
                      <button type="button" onClick={() => setView(it.key)} title="Виж документа" aria-label="Виж документа" className="relative h-16 w-12 shrink-0 overflow-hidden rounded-md bg-white ring-1 ring-slate-200 hover:ring-2 hover:ring-sky-400">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumb} alt="" className="h-full w-full object-cover object-top" />
                        <span className={"absolute bottom-0 right-0 grid h-5 w-5 place-items-center rounded-tl-md [&>svg]:h-3 [&>svg]:w-3 " + tone}>{icon}</span>
                      </button>
                    );
                  })()}
                  <div className="min-w-0 flex-1 basis-40">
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
                        <p className="truncate font-medium">{where}{it.scan?.docType === "credit" && <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">Кредитно известие</span>}{it.scan?.docType === "debit" && <span className="mr-1 rounded bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-800">Дебитно известие</span>}{p.partyName || "Неразпозната фирма"} {p.number && <span className="text-slate-500">· № {p.number}</span>}</p>
                        <p className="text-sm text-slate-600">{p.date ? p.date.split("-").reverse().join(".") : "без дата"} · {it.scan?.currency && it.scan.currency !== "EUR" ? fmtCur(it.scan.total || net, it.scan.currency) : it.scan?.total ? money(it.scan.total) : money(net)} {it.scan?.total ? "общо" : "без ДДС"}</p>
                      </>
                    ) : <p className="truncate font-medium">{where}{it.name}</p>}
                    {it.status === "queued" && <p className="text-sm text-slate-500">Чака ред…</p>}
                    {it.status === "reading" && <p className="text-sm text-slate-500">{it.pages && it.pages.length > 1 ? "Фактурата е на няколко страници, чета ги заедно…" : "Разчитам…"}</p>}
                    {it.status === "skipped" && <p className="text-sm text-slate-500"><LinkedText text={it.msg} newTab /> Ако все пак е фактура, натиснете „Попълни ръчно“ или „Опитай пак“.</p>}
                    {it.status === "inbox" && <p className="text-sm text-slate-600"><LinkedText text={it.msg} newTab /></p>}
                    {it.status === "known" && <p className="text-sm text-emerald-700"><LinkedText text={it.msg} newTab /> {it.knownHref && <Link href={it.knownHref} className="font-medium underline">Отвори</Link>}{it.known === "dup" ? " Не се записва втори път." : " Не я чета пак."}</p>}
                    {it.status === "error" && <p className="text-sm text-rose-700"><LinkedText text={it.msg} newTab /> Документът остава тук: опитайте пак, попълнете го на ръка или го пратете на счетоводителя.</p>}
                    {it.status === "saved" && it.fiscal && <p className="text-sm text-emerald-700">Записан и осчетоводен: продажбите са в касата и в дневника за продажби. <Link href={`/vat/fiscal/${it.id}`} className="font-medium underline">Отвори отчета</Link></p>}
                    {it.status === "ready" && it.fiscal?.warnings.map((w, i) => <p key={i} className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" /><span><LinkedText text={w} newTab /></span></p>)}
                    {it.status === "ready" && it.editing && it.fiscal && fiscalFields(it)}
                    {it.status === "saved" && !it.fiscal && <p className="text-sm text-emerald-700">Записана и осчетоводена. <Link href={`/invoices/${it.id}`} className="font-medium underline">{it.scan?.docType === "credit" ? "Кредитно известие" : it.scan?.docType === "debit" ? "Дебитно известие" : "Фактура"} {it.number}</Link>{it.scan?.docType === "credit" ? (it.kind === "in" ? " · намалява задължението към доставчика." : " · намалява вземането от клиента.") : it.kind === "in" ? " · следва: платете я до падежа." : " · следва: проследете плащането от клиента."}</p>}
                    {it.status === "ready" && it.msg && <p className="text-sm text-rose-700"><LinkedText text={it.msg} newTab /></p>}
                    {it.status === "ready" && it.scan?.continuation && !(it.pages && it.pages.length > 1) && <p className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Изглежда продължение на предишна страница. Ако е част от друга фактура, махнете този ред.</p>}
                    {it.status === "ready" && it.scan?.warnings.map((w, i) => <p key={i} className="mt-1 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" /><span><LinkedText text={w} newTab /></span></p>)}
                    {it.status === "ready" && it.editing && p && invoiceFields(it)}
                  </div>
                  {it.status === "ready" && (
                    <div className="flex w-full shrink-0 flex-wrap justify-end gap-1.5 sm:w-auto sm:flex-nowrap">
                      {!it.fiscal && <select aria-label="Вид" value={it.kind} onChange={(e) => upd(it.key, { kind: e.target.value as "out" | "in" })} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-slate-200">
                        <option value="out">Продажба</option><option value="in">Покупка</option>
                      </select>}
                      <button type="button" onClick={() => save(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"><Check size={14} />Запиши</button>
                      <button type="button" aria-label="Виж документа" title="Виж документа до данните" onClick={() => setView(it.key)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50"><Eye size={14} /><span className="hidden sm:inline">Виж</span></button>
                      <button type="button" aria-label="Промени" title="Промени" onClick={() => upd(it.key, { editing: !it.editing })} className={"grid h-9 w-9 place-items-center rounded-lg ring-1 ring-slate-200 hover:text-slate-700 " + (it.editing ? "bg-sky-50 text-sky-700" : "text-slate-400")}><Pencil size={14} /></button>
                      <button type="button" aria-label="Махни" title="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                  {(it.status === "error" || it.status === "skipped") && it.code !== "denied" && srcs.current.has(it.key) && (
                    <div className="flex w-full shrink-0 flex-wrap justify-end gap-1.5 sm:w-auto sm:flex-nowrap">
                      <button type="button" aria-label="Виж документа" onClick={() => setView(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50"><Eye size={14} /></button>
                      <button type="button" onClick={() => retry(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"><RotateCcw size={14} />Опитай пак</button>
                      <button type="button" onClick={() => manual(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><Pencil size={14} />Попълни ръчно</button>
                      <button type="button" onClick={() => sendPage(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><Inbox size={14} />Към счетоводителя</button>
                      <button type="button" aria-label="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                  {it.status === "known" && (
                    <div className="flex w-full shrink-0 flex-wrap justify-end gap-1.5 sm:w-auto sm:flex-nowrap">
                      {it.known !== "dup" && <button type="button" onClick={() => readAnyway(it)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><RotateCcw size={14} />Прочети все пак</button>}
                      <button type="button" aria-label="Скрий" onClick={() => remove(it.key)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                    </div>
                  )}
                  {(it.status === "error" || it.status === "skipped") && (it.code === "denied" || !srcs.current.has(it.key)) && (
                    <button type="button" aria-label="Махни" onClick={() => remove(it.key)} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"><X size={14} /></button>
                  )}
                </div>
              </div>
            );
          })}
          <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500"><Sparkles size={13} />{busy ? "Докато се чете, може да записвате готовите. " : ""}Проверете фирмата и сумата преди „Запиши“ (молив = промяна). За по-сложни фактури използвайте <Link href="/invoices/scan" className="underline">подробното разчитане</Link>.</p>
        </div>
      )}
      {view && (() => {
        const list = items.filter((i) => srcs.current.has(i.key) && i.status !== "queued" && i.status !== "reading");
        const idx = list.findIndex((i) => i.key === view);
        const it = list[idx];
        if (!it) return null;
        const src = urlOf(it.key)!;
        const p = it.scan?.prefill;
        const go = (d: number) => setView(list[(idx + d + list.length) % list.length].key);
        const saveNext = async () => { const next = list.slice(idx + 1).concat(list.slice(0, idx)).find((x) => x.status === "ready"); await save(it); if (next) setView(next.key); else setView(null); };
        return (
          <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-slate-900/60 p-0 sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setView(null); }}>
            <div className="flex w-full max-w-6xl flex-col overflow-hidden bg-white sm:rounded-2xl md:grid md:grid-cols-[1fr_380px]">
              <div className="relative h-[45vh] bg-slate-100 md:h-auto">
                {src.views.length ? (
                  <div className="h-full overflow-auto">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {src.views.map((v, i) => <img key={v} src={v} alt={`Страница ${i + 1}`} onClick={() => setZoom((z) => !z)} className={(zoom ? "max-w-none w-[200%] cursor-zoom-out" : "w-full cursor-zoom-in") + " mb-2 block bg-white shadow-sm"} />)}
                  </div>
                ) : src.pdf ? <iframe title="Документ" src={`${src.url}#toolbar=0&navpanes=0&view=FitH`} className="h-full w-full" /> : /* eslint-disable-line @next/next/no-img-element */ <img src={src.url} alt="Документ" className="h-full w-full object-contain" />}
                <span className="absolute bottom-2 left-2 flex gap-1.5"><button type="button" onClick={() => setZoom((z) => !z)} className="rounded-lg bg-white/90 px-2.5 py-1 text-xs font-medium shadow">{zoom ? "Цяла страница" : "Увеличи"}</button><a href={src.url} target="_blank" rel="noreferrer" className="rounded-lg bg-white/90 px-2.5 py-1 text-xs font-medium shadow">Отвори файла</a></span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <button type="button" aria-label="Предишен" onClick={() => go(-1)} className="grid h-8 w-8 place-items-center rounded-lg ring-1 ring-slate-200"><ChevronLeft size={16} /></button>
                  <p className="min-w-0 flex-1 truncate text-center text-sm font-semibold">{it.pages ? pagesLabel(it.pages) + " · " : ""}{idx + 1} от {list.length}</p>
                  <button type="button" aria-label="Следващ" onClick={() => go(1)} className="grid h-8 w-8 place-items-center rounded-lg ring-1 ring-slate-200"><ChevronRight size={16} /></button>
                  <button type="button" aria-label="Затвори" onClick={() => setView(null)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 ring-1 ring-slate-200"><X size={16} /></button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
                  <p className="truncate text-xs text-slate-500">{it.name}</p>
                  {it.fiscal ? <p className="mt-1 font-semibold">Отчет от касов апарат {it.fiscal.fiscal.device}</p> : p ? <p className="mt-1 font-semibold">{p.partyName || "Неразпозната фирма"}{p.number && ` · № ${p.number}`}</p> : null}
                  {it.status === "saved" && <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-emerald-800">Записано. <Link href={it.fiscal ? `/vat/fiscal/${it.id}` : `/invoices/${it.id}`} className="font-medium underline">Отвори</Link></p>}
                  {(it.status === "error" || it.status === "skipped" || it.status === "inbox") && <p className="mt-2 text-slate-600"><LinkedText text={it.msg} newTab /></p>}
                  {it.status === "ready" && it.msg && <p className="mt-2 text-rose-700"><LinkedText text={it.msg} newTab /></p>}
                  {it.status === "ready" && (it.fiscal ? fiscalFields(it) : invoiceFields(it))}
                  {it.status === "ready" && (it.fiscal?.warnings ?? it.scan?.warnings ?? []).map((w, i) => <p key={i} className="mt-2 flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" /><span><LinkedText text={w} newTab /></span></p>)}
                </div>
                {(it.status === "error" || it.status === "skipped") && it.code !== "denied" && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
                    <button type="button" onClick={() => manual(it)} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700"><Pencil size={15} />Попълни ръчно</button>
                    <button type="button" onClick={() => retry(it)} className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50"><RotateCcw size={15} />Опитай пак</button>
                    <button type="button" onClick={() => sendPage(it)} className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"><Inbox size={15} />Към счетоводителя</button>
                  </div>
                )}
                {it.status === "ready" && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
                    {!it.fiscal && <select aria-label="Вид" value={it.kind} onChange={(e) => upd(it.key, { kind: e.target.value as "out" | "in" })} className="h-10 rounded-lg bg-white px-2 text-sm ring-1 ring-slate-200"><option value="out">Продажба</option><option value="in">Покупка</option></select>}
                    <button type="button" onClick={saveNext} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700"><Check size={15} />Запиши и следващ</button>
                    <button type="button" onClick={() => { const n = list[idx + 1] ?? list[idx - 1]; remove(it.key); setView(n ? n.key : null); }} className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"><X size={15} />Махни</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
