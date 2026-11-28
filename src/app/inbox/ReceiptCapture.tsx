"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CloudOff, Loader2, RefreshCw } from "lucide-react";

// Опашка в IndexedDB: снимките се пазят в телефона, докато има връзка, и тогава се качват.
type Item = { id?: number; blob: Blob; name: string; type: string; note: string; at: number };
const DB = "schetovodstvo-receipts", STORE = "queue";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => { const q = fn(d.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
const all = () => tx<Item[]>("readonly", (s) => s.getAll() as IDBRequest<Item[]>);
const add = (i: Item) => tx("readwrite", (s) => s.add(i));
const del = (id: number) => tx("readwrite", (s) => s.delete(id));

async function upload(i: { blob: Blob; name: string; note: string }) {
  const fd = new FormData();
  fd.append("file", i.blob, i.name); fd.append("note", i.note);
  const r = await fetch("/inbox/upload", { method: "POST", body: fd });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || `Грешка ${r.status}`), { status: r.status }); }
}

export default function ReceiptCapture() {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [queued, setQueued] = useState(0);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => { try { setQueued((await all()).length); } catch { /* без IndexedDB */ } }, []);
  const flush = useCallback(async () => {
    if (!navigator.onLine) return;
    let items: Item[] = [];
    try { items = await all(); } catch { return; }
    if (!items.length) return;
    setBusy(true);
    let sent = 0;
    for (const i of items) {
      try { await upload(i); await del(i.id!); sent++; }
      catch (e) { if ((e as { status?: number }).status && (e as { status: number }).status < 500 && (e as { status: number }).status !== 401) { await del(i.id!); setMsg(`„${i.name}“: ${(e as Error).message}`); } break; }
    }
    setBusy(false); await refresh();
    if (sent) { setMsg(`Изпратени снимки от опашката: ${sent}.`); router.refresh(); }
  }, [refresh, router]);

  useEffect(() => {
    setOnline(navigator.onLine); refresh(); flush();
    const on = () => { setOnline(true); flush(); }, off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [flush, refresh]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setMsg(""); setBusy(true);
    let direct = 0, saved = 0;
    for (const f of Array.from(files)) {
      const item: Item = { blob: f, name: f.name || `belezhka-${Date.now()}.jpg`, type: f.type, note, at: Date.now() };
      if (navigator.onLine) {
        try { await upload(item); direct++; continue; } catch (e) { const s = (e as { status?: number }).status; if (s && s < 500) { setMsg((e as Error).message); continue; } }
      }
      try { await add(item); saved++; } catch { setMsg("Телефонът не позволи запазване без връзка. Опитайте, когато има интернет."); }
    }
    setBusy(false); setNote(""); if (ref.current) ref.current.value = "";
    await refresh();
    if (direct) { setMsg(`Изпратени: ${direct}.`); router.refresh(); }
    if (saved) setMsg(`Няма връзка: ${saved} снимки чакат в телефона и ще се изпратят сами.`);
  }

  return (
    <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-100">
      <input ref={ref} type="file" accept="image/*,application/pdf" capture="environment" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}Снимай бележка
      </button>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Бележка към снимката (по желание)" className="mt-2 h-10 w-full rounded-lg border-0 bg-white px-3 text-sm ring-1 ring-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
      {!online && <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-800"><CloudOff size={14} />Няма връзка. Снимките се пазят в телефона.</p>}
      {queued > 0 && <p className="mt-2 flex items-center justify-between gap-2 text-xs text-emerald-900"><span>Чакат за изпращане: <b>{queued}</b></span>{online && <button type="button" onClick={flush} className="inline-flex items-center gap-1 font-semibold hover:underline"><RefreshCw size={12} />Изпрати сега</button>}</p>}
      {msg && <p className="mt-2 text-xs text-emerald-900">{msg}</p>}
    </div>
  );
}
