"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { Check, ImagePlus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui";
import { input } from "@/lib/styles";
import { LetterheadFooterPreview, LetterheadHeader, SignStamp } from "@/components/LetterheadView";
import { PALETTE, STYLE_NAMES, type LetterheadStyle, type LetterheadView } from "@/lib/letterhead-types";

/** Смалява картинката в браузъра (до max px) и я връща като PNG data URL, за да е малка и да става и за Word. */
async function shrink(file: File, max: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("Файлът не е картинка.")); i.src = url; });
    const w0 = im.naturalWidth || 600, h0 = im.naturalHeight || 300;
    const k = Math.min(1, max / Math.max(w0, h0));
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w0 * k)); cv.height = Math.max(1, Math.round(h0 * k));
    cv.getContext("2d")!.drawImage(im, 0, 0, cv.width, cv.height);
    return cv.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}

function ImagePick({ label, hint, value, onChange, max }: { label: string; hint: string; value: string; onChange: (v: string) => void; max: number }) {
  const ref = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  return (
    <div>
      <p className="text-sm font-medium">{label}</p>
      <p className="text-xs text-slate-500">{hint}</p>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => ref.current?.click()} className="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50 ring-1 ring-dashed ring-slate-300 hover:bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value ? <img src={value} alt="" className="max-h-16 max-w-[110px] object-contain" /> : <ImagePlus size={22} className="text-slate-400" />}
        </button>
        <div className="flex flex-col gap-1 text-sm">
          <button type="button" onClick={() => ref.current?.click()} className="text-left font-semibold text-emerald-700 hover:underline">{value ? "Смени" : "Избери файл"}</button>
          {value && <button type="button" onClick={() => onChange("")} className="inline-flex items-center gap-1 text-left text-rose-700 hover:underline"><Trash2 size={14} />Махни</button>}
        </div>
      </div>
      {err && <p className="mt-1 text-xs text-rose-700">{err}</p>}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden"
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setErr(""); try { onChange(await shrink(f, max)); } catch (x) { setErr((x as Error).message); } }} />
    </div>
  );
}

const SHOW: [keyof LetterheadView["show"], string][] = [["eik", "ЕИК"], ["vat", "ДДС номер"], ["address", "Адрес"], ["phone", "Телефон"], ["email", "Имейл"], ["web", "Сайт"], ["iban", "IBAN в долния колонтитул"], ["pages", "Номер на страница"]];

export default function LetterheadForm({ initial, action }: { initial: LetterheadView; action: (fd: FormData) => void }) {
  const [v, setV] = useState<LetterheadView>(initial);
  const set = <K extends keyof LetterheadView>(k: K, val: LetterheadView[K]) => setV((o) => ({ ...o, [k]: val }));
  const c = v.company;
  const missing = [!c.phone && "телефон", !c.email && "имейл", !c.address && "адрес"].filter(Boolean);
  return (
    <form action={action} className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_1fr] [&>*]:min-w-0">
      {/* стойностите, които се изпращат */}
      <input type="hidden" name="style" value={v.style} /><input type="hidden" name="color" value={v.color} />
      <input type="hidden" name="logo" value={v.logo} /><input type="hidden" name="stamp" value={v.stamp} /><input type="hidden" name="signature" value={v.signature} />

      <div className="space-y-5">
        <Card className="p-5">
          <label className="flex items-start gap-3">
            <input type="checkbox" name="enabled" checked={v.enabled} onChange={(e) => set("enabled", e.target.checked)} className="mt-1 h-5 w-5 accent-emerald-600" />
            <span><span className="font-semibold">Ползвай бланката на документите</span><span className="block text-sm text-slate-500">Договори, фактури, касови ордери, фишове, писма и протоколи. Справките и формулярите на НАП остават без бланка.</span></span>
          </label>
        </Card>

        <Card className="space-y-4 p-5">
          <ImagePick label="Лого" hint="PNG с прозрачен фон изглежда най-добре. Смалява се автоматично." value={v.logo} onChange={(x) => set("logo", x)} max={700} />
          <div>
            <p className="text-sm font-medium">Изглед</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(Object.keys(STYLE_NAMES) as LetterheadStyle[]).map((s) => (
                <button key={s} type="button" onClick={() => set("style", s)} className={"h-11 rounded-xl text-sm font-semibold ring-1 " + (v.style === s ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200 hover:bg-slate-50")}>{STYLE_NAMES[s]}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-sm font-medium">Цвят</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {PALETTE.map((p) => (
                <button key={p} type="button" aria-label={p} onClick={() => set("color", p)} className="flex h-9 w-9 items-center justify-center rounded-full ring-2 ring-offset-2" style={{ background: p, ["--tw-ring-color" as string]: v.color === p ? p : "transparent" }}>{v.color === p && <Check size={16} className="text-white" />}</button>
              ))}
              <label className="ml-1 inline-flex items-center gap-2 text-sm text-slate-600">друг<input type="color" value={v.color} onChange={(e) => set("color", e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent" /></label>
            </div>
          </div>
          <label className="block text-sm font-medium">Ред под името (по желание)<input name="slogan" value={v.slogan} onChange={(e) => set("slogan", e.target.value)} placeholder="напр. Плодове от Кюстендил от 1998 г." className={input + " mt-1"} /></label>
          <label className="block text-sm font-medium">Сайт<input name="web" value={v.web} onChange={(e) => set("web", e.target.value)} placeholder="www.example.bg" className={input + " mt-1"} /></label>
        </Card>

        <Card className="p-5">
          <p className="text-sm font-medium">Какво да се вижда</p>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
            {SHOW.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`s_${k}`} checked={v.show[k]} onChange={(e) => set("show", { ...v.show, [k]: e.target.checked })} className="h-4 w-4 accent-emerald-600" />{l}</label>
            ))}
          </div>
          <label className="mt-4 block text-sm font-medium">Текст в долния колонтитул (по желание)<input name="footer" value={v.footer} onChange={(e) => set("footer", e.target.value)} placeholder="напр. Регистрирана по ЗДДС · Вписана в ТР" className={input + " mt-1"} /></label>
          {missing.length > 0 && <p className="mt-3 text-xs text-amber-700">Няма въведен {missing.join(", ")}. Добавете ги в <Link href="/settings" className="font-semibold underline">данните за фирмата</Link>, за да излизат на бланката.</p>}
        </Card>

        <Card className="space-y-4 p-5">
          <div>
            <p className="font-semibold">Печат и подпис</p>
            <p className="text-sm text-slate-500">Сканирайте ги на бял лист (или снимайте отгоре) и изрежете. Слагат се до „Съставил“ / „Работодател“ / „Ръководител“.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <ImagePick label="Печат" hint="Кръгъл печат, PNG с прозрачен фон." value={v.stamp} onChange={(x) => set("stamp", x)} max={400} />
            <ImagePick label="Подпис" hint="Подписът на управителя." value={v.signature} onChange={(x) => set("signature", x)} max={500} />
          </div>
          <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
            <input type="checkbox" name="stampOn" checked={v.stampOn} onChange={(e) => set("stampOn", e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
            <span>Слагай печата и подписа автоматично. <span className="text-amber-800">Внимание: всеки, който има достъп до програмата, ще може да издаде документ с вашия подпис.</span></span>
          </label>
        </Card>

        <button className="h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700">Запази бланката</button>
      </div>

      <div className="xl:sticky xl:top-6 xl:self-start">
        <p className="mb-2 text-sm font-medium text-slate-500">Преглед{!v.enabled && " (бланката е изключена, документите още са без нея)"}</p>
        <div className="overflow-x-auto rounded-2xl bg-slate-100 p-3 ring-1 ring-slate-200 md:p-6">
          <div className="mx-auto flex min-h-[640px] w-full min-w-[560px] max-w-[210mm] flex-col bg-white p-10 text-[13px] text-slate-800 shadow-lg">
            <LetterheadHeader v={v} />
            <div className="flex-1">
              <p className="text-center text-lg font-semibold">ТРУДОВ ДОГОВОР</p>
              <p className="text-center text-sm text-slate-500">№ 0001 / 1 декември 2026 г.</p>
              <p className="mt-6">Днес, в гр. София, между <b>{c.name || "Фирмата"}</b>, ЕИК {c.eik || "…"}, представлявано от управителя {c.manager || "…"}, наричано по-долу „Работодател“, и …</p>
              <div className="mt-3 space-y-2">{[90, 96, 84, 70].map((w, i) => <div key={i} className="h-2.5 rounded bg-slate-100" style={{ width: `${w}%` }} />)}</div>
              <div className="mt-16 grid grid-cols-2 gap-10 text-[12px]">
                <div><SignStamp v={{ ...v, enabled: true, stampOn: true }} /><div className="border-t border-slate-400 pt-1">Работодател: {c.manager}</div></div>
                <div><div className="h-20" /><div className="border-t border-slate-400 pt-1">Служител:</div></div>
              </div>
            </div>
            <LetterheadFooterPreview v={v} />
          </div>
        </div>
      </div>
    </form>
  );
}
