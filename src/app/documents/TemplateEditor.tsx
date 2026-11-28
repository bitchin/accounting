"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import DocText from "@/components/DocText";
import { input } from "@/lib/styles";
import { CATEGORIES, FIELDS, fillTemplate, type TplContext } from "@/lib/templates";
import { saveTemplate } from "@/lib/template-actions";

const SAMPLE_EMP = { name: "Иван Петров Иванов", egn: "8001011234", role: "Продавач-консултант", gross: 120000, start_date: "2026-01-05", end_date: null };

export default function TemplateEditor({ t, company, err, ok, side }: {
  t?: { id: number; name: string; category: string; body: string; builtin: boolean }; company: TplContext["company"]; err?: string; ok?: string; side?: React.ReactNode;
}) {
  const [name, setName] = useState(t?.name ?? "");
  const [category, setCategory] = useState(t?.category ?? "Свободни документи");
  const [body, setBody] = useState(t?.body ?? "# ЗАГЛАВИЕ\n\nДнес, {{дата}}, в гр. {{град}}, {{фирма.име}}, ЕИК {{фирма.еик}}, ...\n\n{{поле:Текст}}\n\n> Управител: ........................\n> {{фирма.управител}}");
  const [newField, setNewField] = useState("");
  const [preview, setPreview] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const insert = (snippet: string) => {
    const el = ta.current;
    if (!el) { setBody(body + snippet); return; }
    const a = el.selectionStart, b = el.selectionEnd;
    const next = body.slice(0, a) + snippet + body.slice(b);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = a + snippet.length; });
  };
  const sample = fillTemplate(body, { company, employee: SAMPLE_EMP, date: new Date().toISOString().slice(0, 10) });
  return (
    <div>
      <Link href={t ? `/documents/${t.id}/fill` : "/documents"} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{t ? "Към попълването" : "Документи"}</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">{t ? "Редакция на шаблон" : "Нов шаблон"}</h1>
      <Notice err={err} ok={ok} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <form action={saveTemplate}>
        <Card className="space-y-4 p-5 md:p-6">
          {t && <input type="hidden" name="id" value={t.id} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><label className="mb-1.5 block text-sm font-medium">Име на шаблона</label><input name="name" required className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="напр. Заповед за командировка" /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Вид</label>
              <select name="category" className={input} value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium">Текст</label>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm">
              <button type="button" onClick={() => setPreview(false)} className={!preview ? "rounded-md bg-white px-3 py-1 shadow-sm" : "px-3 py-1 text-slate-600"}>Текст</button>
              <button type="button" onClick={() => setPreview(true)} className={preview ? "rounded-md bg-white px-3 py-1 shadow-sm" : "px-3 py-1 text-slate-600"}>Преглед</button>
            </div>
          </div>
          <input type="hidden" name="body" value={body} />
          {preview
            ? <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200"><DocText text={sample} /><p className="mt-4 text-xs text-slate-400">Прегледът е с примерен служител.</p></div>
            : <textarea ref={ta} value={body} onChange={(e) => setBody(e.target.value)} rows={22} spellCheck={false} className={input + " h-auto py-3 font-mono text-sm leading-relaxed"} />}
          <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази шаблона</button>
        </Card>
        </form>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Попълва се само</h2>
            <p className="mb-3 text-xs text-slate-500">Натиснете, за да вмъкнете на мястото на курсора.</p>
            <div className="flex flex-wrap gap-1.5">
              {FIELDS.map((f) => <button type="button" key={f.key} onClick={() => insert(`{{${f.key}}}`)} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-100 hover:bg-emerald-100">{f.label}</button>)}
            </div>
            <h2 className="mt-5 font-semibold">Поле за попълване</h2>
            <p className="mb-2 text-xs text-slate-500">Пита се преди печат, напр. „Номер на заповедта“.</p>
            <div className="flex gap-2">
              <input value={newField} onChange={(e) => setNewField(e.target.value)} placeholder="Описание на полето" className={input + " h-10 text-sm"} />
              <button type="button" disabled={!newField.trim()} onClick={() => { insert(`{{поле:${newField.trim()}}}`); setNewField(""); }} className="h-10 shrink-0 rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-40">Вмъкни</button>
            </div>
            <h2 className="mt-5 font-semibold">Оформление</h2>
            <ul className="mt-1 space-y-1 text-xs text-slate-600">
              <li><code># Текст</code> заглавие в центъра</li>
              <li><code>## Текст</code> удебелен ред</li>
              <li><code>&gt; Текст</code> подравнено вдясно (подписи)</li>
              <li>Празен ред = нов абзац</li>
            </ul>
          </Card>
          {side}
        </div>
      </div>
    </div>
  );
}
