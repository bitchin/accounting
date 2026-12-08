"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Camera, FileUp, KeyRound, Loader2, Sparkles } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import { money } from "@/lib/format";
import { fmtCur } from "@/lib/fx";
import { scanInvoice, type ScanResult } from "@/lib/actions";
import { fullPage, halves, pdfPageCount, renderPdfPage } from "@/lib/pdf-pages";
import InvoiceForm from "../new/InvoiceForm";
import LinkedText from "@/components/LinkedText";

/** Смалява снимката от телефона, за да се качва бързо (до 2000 px, JPEG). */
async function shrink(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.type === "image/gif") return f;
  try {
    const bmp = await createImageBitmap(f);
    const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], "faktura.jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

export default function ScanClient({ parties, vatRegistered = true }: { parties: { id: number; name: string; country: string }[]; vatRegistered?: boolean }) {
  const cam = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [res, setRes] = useState<ScanResult | null>(null);
  const [busy, start] = useTransition();

  function go(f: File | undefined) {
    if (!f) return;
    setRes(null);
    setPreview(f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    start(async () => {
      const fd = new FormData();
      fd.append("file", await shrink(f));
      // сканиран PDF от една страница: картината ѝ и увеличени половини, за да се четат ситните цифри
      if (f.type === "application/pdf") {
        const b = await f.arrayBuffer();
        if ((await pdfPageCount(b.slice(0))) === 1) {
          const r = await renderPdfPage(b, 1);
          if (r) {
            if (!r.hasText) { const m = await fullPage(r.canvas); if (m) fd.append("main", new File([m], "stranica.jpg", { type: "image/jpeg" })); }
            (await halves(r.canvas)).forEach((t, i) => fd.append("img", new File([t], `chast-${i + 1}.jpg`, { type: "image/jpeg" })));
          }
        }
      }
      try { setRes(await scanInvoice(fd)); }
      catch { setRes({ ok: false, code: "failed", message: "Файлът е твърде голям или връзката прекъсна." }); }
    });
  }

  if (res?.ok) {
    return (
      <InvoiceForm kind={res.kind} parties={parties} prefill={res.prefill} vatRegistered={vatRegistered} banner={
        <div className="mb-5 space-y-2">
          {res.scanFile && <input type="hidden" name="scan_attachment" value={res.scanFile} />}
          <div className="flex items-start gap-2 rounded-xl bg-violet-50 p-3 text-sm text-violet-900 ring-1 ring-violet-100">
            <Sparkles size={18} className="mt-px shrink-0" />
            <span>Попълних полетата от фактурата{res.total ? ` (общо ${res.currency && res.currency !== "EUR" ? fmtCur(res.total, res.currency) : money(res.total)})` : ""}. Проверете ги и натиснете „Запиши“.{res.scanFile ? " Снимката ще се прикачи към фактурата." : ""}</span>
          </div>
          {res.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100"><AlertTriangle size={18} className="mt-px shrink-0" /><span><LinkedText text={w} newTab /></span></div>
          ))}
        </div>
      } />
    );
  }

  return (
    <>
      <Link href="/invoices?tab=in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Фактури</Link>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight md:text-3xl">Снимай фактура</h1>
      <p className="mb-6 text-sm text-slate-500 md:text-base">Програмата ще прочете фирмата, номера, датите и сумите вместо вас.</p>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-5 md:p-8">
          <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => go(e.target.files?.[0])} />
          <input ref={pick} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => go(e.target.files?.[0])} />
          {busy ? (
            <div className="flex flex-col items-center gap-4 py-8 text-center">
              {/* преглед на локален файл (blob:), next/image не е нужен */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview && <img src={preview} alt="" className="max-h-64 rounded-xl object-contain ring-1 ring-slate-200" />}
              <p className="flex items-center gap-2 font-medium"><Loader2 size={18} className="animate-spin text-emerald-600" />Чета фактурата… (10–20 секунди)</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => cam.current?.click()} className="flex flex-col items-center gap-3 rounded-2xl bg-emerald-600 px-4 py-8 text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]">
                <Camera size={28} /><span className="text-base font-semibold">Снимай с телефона</span>
              </button>
              <button type="button" onClick={() => pick.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); go(e.dataTransfer.files[0]); }}
                className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-slate-200 px-4 py-8 transition hover:border-emerald-400 hover:bg-emerald-50/40">
                <FileUp size={28} className="text-emerald-700" /><span className="text-base font-semibold">Избери снимка или PDF</span>
              </button>
            </div>
          )}

          {res && !res.ok && (res.code === "nokey" ? (
            <div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100">
              <p className="flex items-center gap-2 font-semibold"><KeyRound size={18} />Нужен е ключ за изкуствения интелект</p>
              <p className="mt-1">{res.message} Разчитането работи с Claude или OpenAI и струва около 1–3 евроцента на фактура.</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Създайте API ключ в <a className="font-medium underline" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> (Claude) или <a className="font-medium underline" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">platform.openai.com</a> (OpenAI).</li>
                <li>Въведете го в <Link href="/settings#ai" className="font-medium underline">Данни за фирмата → Изкуствен интелект</Link> и изберете кой да чете фактурите.</li>
              </ol>
            </div>
          ) : (
            <p className="mt-5 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><LinkedText text={res.message} newTab /></p>
          ))}
          <p className="mt-5 text-sm text-slate-500">Предпочитате на ръка? <Link href="/invoices/new?kind=in" className="font-medium text-emerald-700 hover:underline">Въведи фактурата ръчно</Link></p>
        </Card>
        <div className="space-y-4">
          <Explain title="За добра снимка">
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>Цялата фактура да се вижда, без пръсти върху сумите.</li>
              <li>Добра светлина, без отблясъци.</li>
              <li>Ако фактурата е по имейл, качете направо PDF файла.</li>
            </ul>
          </Explain>
          <Explain title="Какво ще стане">
            Ще видите попълнена форма. Нищо не се записва, преди да я проверите и потвърдите. Ако фирмата е нова, ще я добавя.
          </Explain>
        </div>
      </div>
    </>
  );
}
