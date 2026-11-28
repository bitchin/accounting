// Превръща видимата при печат страница в прост модел (абзаци, таблици, картинки), от който се прави Word файл.
// extractDoc се изпълнява в браузъра без прозорец (page.evaluate), затова е самостоятелна функция без import-и.

export type Border = { w: number; color: string };            // дебелина в px
export type Run =
  | { t: "text"; text: string; b?: boolean; i?: boolean; u?: boolean; size: number; color?: string }   // size в px
  | { t: "img"; data: string; w: number; h: number }                                                  // PNG/JPEG data URL, размер в px
  | { t: "br" };
export type Para = { t: "p"; runs: Run[]; align?: "left" | "center" | "right" | "justify"; before?: number; indent?: number; hanging?: number; top?: Border; bottom?: Border; shade?: string };
export type Cell = { blocks: Block[]; span: number; w: number; align?: Para["align"]; top?: Border; bottom?: Border; left?: Border; right?: Border; shade?: string; pad: [number, number, number, number]; valign?: "top" | "center" | "bottom" };
export type Table = { t: "table"; rows: Cell[][]; widths: number[]; layout: boolean; before?: number; width: number; align?: "left" | "center" | "right" };
export type Block = Para | Table;
export type DocModel = { blocks: Block[]; pageWidth: number; letterhead: boolean };

export function extractDoc(): DocModel {
  // цветовете може да са oklch(...) (Tailwind 4): канвасът ги превръща в RGB
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true })!;
  const memo = new Map<string, string | undefined>();
  const hex = (c: string): string | undefined => {
    if (!c || c === "transparent") return undefined;
    if (memo.has(c)) return memo.get(c);
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
    const v = a < 26 ? undefined : [r, g, b].map((x) => {
      // полупрозрачен цвят върху бяло
      const y = Math.round(x * (a / 255) + 255 * (1 - a / 255));
      return y.toString(16).padStart(2, "0");
    }).join("");
    memo.set(c, v);
    return v;
  };
  const css = (el: Element) => getComputedStyle(el);
  const visible = (el: Element) => { const s = css(el); return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.01; };
  const isInline = (el: Element) => { const d = css(el).display; return d === "inline" || d === "inline-block" || d === "inline-flex" || d === "contents"; };
  const border = (s: CSSStyleDeclaration, side: "Top" | "Bottom" | "Left" | "Right") => {
    const w = parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) || 0;
    const st = s.getPropertyValue(`border-${side.toLowerCase()}-style`);
    if (w < 0.5 || st === "none" || st === "hidden") return undefined;
    const color = hex(s.getPropertyValue(`border-${side.toLowerCase()}-color`));
    return color ? { w, color } : undefined;
  };
  const bg = (s: CSSStyleDeclaration, el?: Element) => {
    const c = hex(s.backgroundColor);
    if (c !== "ffffff") return c;
    // бяло е важно само върху цветен фон (напр. логото в цветната лента)
    for (let p = el?.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) { const pc = hex(css(p).backgroundColor); if (pc && pc !== "ffffff") return c; }
    return undefined;
  };
  const alignOf = (s: CSSStyleDeclaration): Para["align"] => {
    const a = s.textAlign;
    return a === "center" ? "center" : a === "right" || a === "end" ? "right" : a === "justify" ? "justify" : undefined;
  };

  const imgRun = (el: HTMLImageElement): Run | null => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    let data = el.currentSrc || el.src;
    if (!/^data:image\/(png|jpeg);/.test(data)) {
      try {
        const cv = document.createElement("canvas");
        cv.width = el.naturalWidth || r.width; cv.height = el.naturalHeight || r.height;
        cv.getContext("2d")!.drawImage(el, 0, 0, cv.width, cv.height);
        data = cv.toDataURL("image/png");
      } catch { return null; }
    }
    return { t: "img", data, w: r.width, h: r.height };
  };

  const textRuns = (node: Text): Run[] => {
    const el = node.parentElement!;
    const s = css(el);
    let text = (node.textContent ?? "").replace(/[\s ]+/g, (m) => (m.includes(" ") ? " " : " "));
    if (!text) return [];
    if (s.textTransform === "uppercase") text = text.toUpperCase();
    const color = hex(s.color);
    return [{ t: "text", text, b: Number(s.fontWeight) >= 600 || undefined, i: s.fontStyle === "italic" || undefined, u: s.textDecorationLine.includes("underline") || undefined, size: parseFloat(s.fontSize) || 14, color: color && color !== "000000" ? color : undefined }];
  };

  const inlineRuns = (el: Element): Run[] => {
    if (!visible(el)) return [];
    if (el.tagName === "BR") return [{ t: "br" }];
    if (el.tagName === "IMG") { const r = imgRun(el as HTMLImageElement); return r ? [r] : []; }
    if (el.tagName === "INPUT" || el.tagName === "BUTTON" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.tagName === "SVG" || el.tagName === "svg") return [];
    const out: Run[] = [];
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) out.push(...textRuns(n as Text));
      else if (n.nodeType === 1) out.push(...inlineRuns(n as Element));
    }
    return out;
  };

  const trimRuns = (runs: Run[]) => {
    const r = runs.slice();
    while (r.length && r[0].t === "text" && !(r[0] as { text: string }).text.trim()) r.shift();
    while (r.length && r[r.length - 1].t === "text" && !(r[r.length - 1] as { text: string }).text.trim()) r.pop();
    if (r[0]?.t === "text") r[0] = { ...r[0], text: r[0].text.replace(/^ +/, "") };
    const l = r[r.length - 1];
    if (l?.t === "text") r[r.length - 1] = { ...l, text: l.text.replace(/ +$/, "") };
    return r;
  };

  const setBorder = (blocks: Block[], side: "top" | "bottom", b: Border | undefined) => {
    if (!b || !blocks.length) return;
    const t = side === "top" ? blocks[0] : blocks[blocks.length - 1];
    if (t.t === "p") { if (!t[side]) t[side] = b; return; }
    const row = side === "top" ? t.rows[0] : t.rows[t.rows.length - 1];
    for (const c of row) if (!c[side]) c[side] = b;
  };

  const pad = (s: CSSStyleDeclaration): Cell["pad"] => [parseFloat(s.paddingTop) || 0, parseFloat(s.paddingRight) || 0, parseFloat(s.paddingBottom) || 0, parseFloat(s.paddingLeft) || 0];

  function htmlTable(el: HTMLTableElement): Table {
    const tw = el.getBoundingClientRect().width || 1;
    const rows: Cell[][] = [];
    let widths: number[] = [];
    for (const tr of Array.from(el.rows)) {
      if (!visible(tr)) continue;
      const trs = css(tr);
      const row: Cell[] = [];
      for (const td of Array.from(tr.cells)) {
        if (!visible(td)) continue;
        const s = css(td);
        row.push({
          blocks: blocksOf(td), span: td.colSpan || 1, w: td.getBoundingClientRect().width,
          align: alignOf(s), pad: pad(s), valign: s.verticalAlign === "middle" ? "center" : s.verticalAlign === "bottom" ? "bottom" : "top",
          top: border(s, "Top") ?? border(trs, "Top"), bottom: border(s, "Bottom") ?? border(trs, "Bottom"),
          left: border(s, "Left"), right: border(s, "Right"), shade: bg(s) ?? bg(trs),
        });
      }
      if (row.length) {
        rows.push(row);
        if (row.every((c) => c.span === 1) && row.length > widths.length) widths = row.map((c) => c.w / tw);
      }
    }
    if (!widths.length) { const n = Math.max(1, ...rows.map((r) => r.reduce((a, c) => a + c.span, 0))); widths = Array(n).fill(1 / n); }
    // таблица, подравнена вдясно (напр. сумите във фактурата)
    const pr = el.parentElement?.getBoundingClientRect(), r = el.getBoundingClientRect();
    const align = pr && r.width < pr.width * 0.8 && Math.abs(r.right - pr.right) < 3 && r.left - pr.left > 20 ? "right" : undefined;
    return { t: "table", rows, widths, layout: false, width: Math.min(1, tw / pageW), align };
  }

  /** Елементи един до друг (flex/grid) → таблица без рамки, ред по ред. */
  function layout(el: Element, kids: Element[]): Block[] | null {
    const rs = kids.map((k) => ({ k, r: k.getBoundingClientRect() })).filter((x) => x.r.width > 0 || x.r.height > 0);
    if (rs.length < 2) return null;
    const rows: { k: Element; r: DOMRect }[][] = [];
    for (const x of rs) {
      const cur = rows[rows.length - 1];
      const prev = cur?.[cur.length - 1];
      if (cur && prev && x.r.top < Math.max(...cur.map((c) => c.r.bottom)) - 2 && x.r.left >= prev.r.right - 4) cur.push(x);
      else rows.push([x]);
    }
    if (rows.every((r) => r.length === 1)) return null;
    const er = el.getBoundingClientRect();
    const s = css(el);
    const out: Block[] = [];
    let i = 0;
    while (i < rows.length) {
      if (rows[i].length === 1) { out.push(...blocksOf(rows[i][0].k)); i++; continue; }
      const n = rows[i].length;
      const group: typeof rows = [];
      while (i < rows.length && rows[i].length === n) group.push(rows[i++]);
      // ширините: от разстоянията между колоните, за да остане празното място (justify-between)
      const first = group[0];
      const lefts = first.map((c) => c.r.left - er.left);
      const widths = first.map((c, j) => ((j + 1 < n ? lefts[j + 1] : er.width) - (j === 0 ? 0 : lefts[j])) / (er.width || 1));
      // всяка колона поне колкото текста си + малко въздух (в Word шрифтът е друг и е малко по-широк)
      first.forEach((c, j) => {
        const need = Math.min(0.7, (c.r.width / (er.width || 1)) * 1.15);
        if (widths[j] >= need) return;
        const big = widths.indexOf(Math.max(...widths));
        if (big === j) return;
        const take = Math.min(need - widths[j], widths[big] - (first[big].r.width / (er.width || 1)));
        if (take > 0) { widths[j] += take; widths[big] -= take; }
      });
      const cells = group.map((row) => row.map((c, j) => {
        const cs = css(c.k);
        const al = alignOf(cs) ?? (j === n - 1 && n > 1 && c.r.right >= er.right - 2 && c.r.left - er.left > er.width * 0.4 && s.justifyContent.includes("between") ? "right" : undefined);
        const bl = blocksOf(c.k);
        if (al) for (const b of bl) if (b.t === "p" && !b.align) b.align = al;
        return { blocks: bl, span: 1, w: widths[j] * er.width, pad: [0, j < n - 1 ? 6 : 0, 0, j > 0 ? 6 : 0] as Cell["pad"], valign: (cs.display.includes("flex") && cs.flexDirection.startsWith("column") && /end/.test(cs.justifyContent) ? "bottom" : s.alignItems === "center" ? "center" : s.alignItems === "flex-end" || s.alignItems === "end" ? "bottom" : "top") as Cell["valign"], shade: bg(cs, c.k), top: border(cs, "Top"), bottom: border(cs, "Bottom") } satisfies Cell;
      }));
      out.push({ t: "table", rows: cells, widths, layout: true, width: Math.min(1, er.width / pageW) });
    }
    return out;
  }

  function blocksOf(el: Element): Block[] {
    if (!visible(el)) return [];
    if (el.tagName === "TABLE") return [htmlTable(el as HTMLTableElement)];
    if (el.tagName === "IMG") { const r = imgRun(el as HTMLImageElement); return r ? [{ t: "p", runs: [r], align: alignOf(css(el.parentElement!)) }] : []; }
    if (el.tagName === "STYLE" || el.tagName === "SCRIPT" || el.tagName === "FORM" && !el.textContent?.trim()) return [];
    const s = css(el);
    const kids = Array.from(el.children).filter((k) => visible(k) && css(k).position !== "absolute" && css(k).position !== "fixed");
    const directText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim());
    const absImgs = Array.from(el.querySelectorAll(":scope > img")).filter((k) => css(k).position === "absolute");
    let out: Block[] = [];

    if (absImgs.length && !kids.length) {
      // печат и подпис един върху друг → една редица картинки
      const runs = absImgs.map((k) => imgRun(k as HTMLImageElement)).filter(Boolean) as Run[];
      out = runs.length ? [{ t: "p", runs }] : [];
    } else {
      const lay = !directText && kids.length > 1 && !kids.some(isInline) ? layout(el, kids) : null;
      if (lay) out = lay;
      else {
        let runs: Run[] = [];
        const flush = () => {
          const r = trimRuns(runs);
          runs = [];
          if (r.length) out.push({ t: "p", runs: r, align: alignOf(s) });
        };
        const gap = s.display.includes("flex") && s.flexDirection.startsWith("column") ? parseFloat(s.rowGap) || 0 : s.display.includes("grid") ? parseFloat(s.rowGap) || 0 : 0;
        let firstBlock = true, prevMb = 0;
        for (const n of Array.from(el.childNodes)) {
          if (n.nodeType === 3) { runs.push(...textRuns(n as Text)); continue; }
          if (n.nodeType !== 1) continue;
          const k = n as Element;
          if (!visible(k)) continue;
          if (isInline(k)) { runs.push(...inlineRuns(k)); continue; }
          flush();
          const b = blocksOf(k);
          if (b.length) {
            const ks = css(k);
            const mt = Math.max(parseFloat(ks.marginTop) || 0, prevMb) + (firstBlock ? 0 : gap);
            prevMb = parseFloat(ks.marginBottom) || 0;
            if (b[0].before === undefined) b[0].before = mt;
            setBorder(b, "top", border(ks, "Top"));
            setBorder(b, "bottom", border(ks, "Bottom"));
            const pt = parseFloat(ks.paddingTop) || 0;
            if (pt && b[0].t === "p") b[0].before = (b[0].before ?? 0) + pt;
            firstBlock = false;
          }
          out.push(...b);
        }
        flush();
      }
    }

    if (el.tagName === "LI") {
      const ol = el.parentElement?.tagName === "OL";
      const idx = Array.from(el.parentElement?.children ?? []).indexOf(el) + 1;
      const p = out.find((b) => b.t === "p") as Para | undefined;
      const ref = p?.runs.find((r) => r.t === "text") as { size: number } | undefined;
      if (p) { p.runs.unshift({ t: "text", text: ol ? `${idx}. ` : "• ", size: ref?.size ?? 14 }); p.indent = 22; p.hanging = 16; }
    }
    // цветен фон на блок (напр. цветната лента на бланката)
    const shade = bg(s, el);
    if (shade) for (const b of out) {
      if (b.t === "p") b.shade ??= shade;
      else for (const r of b.rows) for (const c of r) c.shade ??= shade;
    }
    return out;
  }

  const root = document.querySelector("main") ?? document.body;
  const pageW = (root.querySelector(".print-sheet, article") ?? root).getBoundingClientRect().width || 700;
  return { blocks: blocksOf(root), pageWidth: pageW, letterhead: !!document.querySelector(".letterhead") };
}
