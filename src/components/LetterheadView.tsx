/* eslint-disable @next/next/no-img-element -- картинките са data URL от бланката, next/image не е нужен */
import type { CSSProperties } from "react";
import { contactLines, footerLine, validColor, type LetterheadView } from "@/lib/letterhead-types";

// Рисува бланката. Ползва се и на сървъра (документите), и в браузъра (прегледът в Настройки).

/** Части, които се пренасят само между тях (а не по средата на „ДДС № BG…“). */
function Items({ list }: { list: string[] }) {
  return <>{list.map((x, i) => <span key={i}>{i > 0 && " · "}<span className="whitespace-nowrap">{x}</span></span>)}</>;
}

const exact: CSSProperties = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" };

/** Горната част на бланката: лого, име и данни на фирмата. */
export function LetterheadHeader({ v }: { v: LetterheadView }) {
  const color = validColor(v.color);
  const { ids, address, contact } = contactLines(v);
  const name = v.company.name || "Име на фирмата";
  const logo = v.logo ? <img src={v.logo} alt="" className="block max-h-16 max-w-[170px] object-contain" /> : null;

  if (v.style === "band") {
    return (
      <header className="letterhead mb-8 overflow-hidden rounded-xl print:rounded-none" style={{ ...exact, background: color }}>
        <div className="flex items-center gap-4 px-6 py-5 text-white">
          {logo && <div className="shrink-0 rounded-lg bg-white p-2" style={exact}>{logo}</div>}
          <div className="min-w-[38%] flex-1">
            <p className="text-[21px] font-bold leading-tight tracking-tight">{name}</p>
            {v.slogan && <p className="mt-0.5 text-[12px] opacity-85">{v.slogan}</p>}
          </div>
          <div className="max-w-[48%] text-right text-[11px] leading-relaxed opacity-95">
            {ids.length > 0 && <p><Items list={ids} /></p>}
            {address && <p>{address}</p>}
            {contact.length > 0 && <p><Items list={contact} /></p>}
          </div>
        </div>
      </header>
    );
  }

  if (v.style === "center") {
    return (
      <header className="letterhead mb-8 text-center">
        {logo && <div className="mb-2 flex justify-center">{logo}</div>}
        <p className="text-[22px] font-bold uppercase leading-tight tracking-[0.08em]" style={{ color }}>{name}</p>
        {v.slogan && <p className="mt-0.5 text-[12px] italic text-slate-500">{v.slogan}</p>}
        <div className="mx-auto mt-2 flex max-w-[60%] items-center gap-2" style={exact}>
          <span className="h-px flex-1" style={{ background: color }} /><span className="h-1.5 w-1.5 rotate-45" style={{ background: color }} /><span className="h-px flex-1" style={{ background: color }} />
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-600"><Items list={[...ids, address].filter(Boolean)} /></p>
        {contact.length > 0 && <p className="text-[11px] leading-relaxed text-slate-600"><Items list={contact} /></p>}
      </header>
    );
  }

  return (
    <header className="letterhead mb-8 border-b-2 pb-4" style={{ ...exact, borderColor: color }}>
      <div className="flex items-center justify-between gap-6">
        <div className="flex min-w-[45%] items-center gap-4">
          {logo && <div className="shrink-0">{logo}</div>}
          <div className="min-w-0">
            <p className="text-[21px] font-bold leading-tight tracking-tight" style={{ color }}>{name}</p>
            {v.slogan && <p className="mt-0.5 text-[12px] text-slate-500">{v.slogan}</p>}
          </div>
        </div>
        <div className="max-w-[50%] text-right text-[11px] leading-relaxed text-slate-600">
          {ids.length > 0 && <p><Items list={ids} /></p>}
          {address && <p>{address}</p>}
          {contact.length > 0 && <p><Items list={contact} /></p>}
        </div>
      </div>
    </header>
  );
}

/** Долният колонтитул в прегледа (на хартия и в PDF той е на всяка страница, вж. LetterheadPageStyle). */
export function LetterheadFooterPreview({ v }: { v: LetterheadView }) {
  const line = footerLine(v);
  return (
    <footer className="mt-10 flex items-end justify-between gap-4 border-t pt-2 text-[9.5px] text-slate-500" style={{ borderColor: validColor(v.color) }}>
      <span>{line}</span>{v.show.pages && <span className="shrink-0">Стр. 1 от 1</span>}
    </footer>
  );
}

const cssStr = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;

/** CSS за хартията: полета на листа и долен колонтитул с номер на страницата на всеки лист. */
export function LetterheadPageStyle({ v }: { v: LetterheadView }) {
  const line = footerLine(v);
  const color = validColor(v.color);
  const box = `font-family: var(--font-inter), system-ui, sans-serif; font-size: 7.5pt; color: #64748b; vertical-align: top; padding-top: 4mm;`;
  const css = `@page { margin: 16mm 15mm 18mm 15mm;
  @bottom-left { content: ${cssStr(line)}; ${box} border-top: 0.6pt solid ${color}; }
  ${v.show.pages ? `@bottom-right { content: "Стр. " counter(page) " от " counter(pages); ${box} border-top: 0.6pt solid ${color}; white-space: nowrap; }` : ""}
}
body:has(.letterhead) .lh-hide { display: none !important; }`;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}

/** Подпис и печат над реда за подпис (само ако са качени и включени). */
export function SignStamp({ v, className = "" }: { v: LetterheadView; className?: string }) {
  if (!v.enabled || !v.stampOn || (!v.signature && !v.stamp)) return null;
  return (
    <div className={"pointer-events-none relative h-20 " + className} aria-hidden>
      {v.stamp && <img src={v.stamp} alt="" className="absolute left-8 top-0 h-20 w-20 object-contain opacity-90" />}
      {v.signature && <img src={v.signature} alt="" className="absolute bottom-0 left-0 h-14 max-w-[160px] object-contain" />}
    </div>
  );
}
