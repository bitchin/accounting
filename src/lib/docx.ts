import "server-only";
import {
  AlignmentType, BorderStyle, LineRuleType, Document, Footer, ImageRun, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType,
  TableRow, TabStopType, TextRun, VerticalAlign, WidthType, CharacterSet, type IBorderOptions, type IPropertiesOptions, type ParagraphChild,
} from "docx";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withPrintPage } from "./pdf";
import { extractDoc, type Block, type Border, type Cell, type DocModel, type Para, type Run } from "./doc-extract";
import { letterheadView } from "./letterhead";
import { footerLine, validColor } from "./letterhead-types";

// Word (.docx) от същата страница, която се печата: браузърът без прозорец я отваря в печатен изглед,
// extractDoc я превръща в абзаци и таблици, а пакетът docx пише файла. На сървъра не трябва нищо допълнително.

// Montserrat се вгражда във файла (само латиница и кирилица, ~250 KB), за да изглежда като PDF-а и на компютър без този шрифт.
// Ако файловете липсват, документът пак се прави, а Word показва най-близкия шрифт без засечки.
const FONT = "Montserrat";
const FONT_DIR = join(process.cwd(), "public", "fonts", "montserrat");
type FontOptions = NonNullable<IPropertiesOptions["fonts"]>[number];
let fontCache: FontOptions[] | null = null;
async function embeddedFonts(): Promise<FontOptions[]> {
  if (fontCache) return fontCache;
  try {
    const [data, bold, italic, boldItalic] = await Promise.all(["Regular", "Bold", "Italic", "BoldItalic"].map((w) => readFile(join(FONT_DIR, `Montserrat-${w}.ttf`))));
    fontCache = [{ name: FONT, data, bold, italic, boldItalic, characterSet: CharacterSet.ANSI }];
  } catch { fontCache = []; }
  return fontCache;
}
const PAGE_W = 11906, MARGIN_X = 850, MARGIN_TOP = 907, MARGIN_BOTTOM = 1020; // A4, 15/16/18 mm в twips
const CONTENT_W = PAGE_W - 2 * MARGIN_X;
const tw = (px: number) => Math.max(0, Math.round(px * 15));
const hp = (px: number) => Math.max(10, Math.round(px * 1.5));
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const bd = (b?: Border): IBorderOptions | undefined => (b ? { style: BorderStyle.SINGLE, size: Math.max(4, Math.round(b.w * 6)), color: b.color.toUpperCase() } : undefined);
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED } as const;

let imgScale = 1; // px на страницата → px в Word (листът в браузъра е по-широк от полето в Word)

function run(r: Run, maxW: number): ParagraphChild | null {
  if (r.t === "br") return new TextRun({ break: 1 });
  if (r.t === "img") {
    const m = r.data.match(/^data:image\/(png|jpeg);base64,(.+)$/);
    if (!m) return null;
    const k = Math.min(imgScale, maxW / r.w);
    return new ImageRun({ type: m[1] === "png" ? "png" : "jpg", data: Buffer.from(m[2], "base64"), transformation: { width: Math.round(r.w * k), height: Math.round(r.h * k) } });
  }
  return new TextRun({ text: r.text, bold: r.b, italics: r.i, underline: r.u ? {} : undefined, size: hp(r.size), color: r.color?.toUpperCase(), font: FONT });
}

function para(p: Para, maxWpx: number) {
  const kids = p.runs.map((r) => run(r, maxWpx)).filter(Boolean) as ParagraphChild[];
  return new Paragraph({
    children: kids,
    alignment: p.align ? ALIGN[p.align] : undefined,
    spacing: p.runs.some((r) => r.t === "img") ? { before: tw(Math.min(p.before ?? 0, 60)), after: 0 } : { before: tw(Math.min(p.before ?? 0, 60)), after: 0, line: 264, lineRule: LineRuleType.AUTO },
    indent: p.indent ? { left: tw(p.indent), hanging: tw(p.hanging ?? 0) } : undefined,
    border: p.top || p.bottom ? { top: bd(p.top) ? { ...bd(p.top)!, space: 2 } : undefined, bottom: bd(p.bottom) ? { ...bd(p.bottom)!, space: 4 } : undefined } : undefined,
    shading: p.shade ? { type: ShadingType.CLEAR, fill: p.shade.toUpperCase(), color: "auto" } : undefined,
  });
}

function blocks(list: Block[], widthTw: number, pxPerTw: number): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const b of list) {
    if (b.t === "p") {
      if (!b.runs.length && !b.top && !b.bottom) continue;
      out.push(para(b, widthTw / 15));
      continue;
    }
    if (!b.rows.length) continue;
    // ширината на таблицата: колкото е на листа, но не повече от мястото
    const tWidth = Math.round(Math.min(widthTw, Math.max(widthTw * 0.25, b.layout ? widthTw * Math.min(1, b.width * 1.02) : widthTw * b.width)));
    const fullW = b.layout ? widthTw : tWidth;
    const cols = b.widths.map((w) => Math.max(200, Math.round(w * fullW)));
    const before = b.before ? tw(Math.min(b.before, 60)) : 0;
    // празен ред между две таблици, иначе Word ги слепва в една
    const prevTable = out[out.length - 1] instanceof Table;
    if (before >= 90 || prevTable) out.push(new Paragraph({ children: [], spacing: { before: 0, after: 0, line: Math.max(before, 40), lineRule: LineRuleType.EXACT } }));
    out.push(new Table({
      width: { size: fullW, type: WidthType.DXA },
      alignment: b.align === "right" ? AlignmentType.RIGHT : b.align === "center" ? AlignmentType.CENTER : undefined,
      columnWidths: cols,
      layout: TableLayoutType.FIXED,
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
      rows: b.rows.map((row) => new TableRow({
        cantSplit: b.layout,
        children: (() => {
          let ci = 0;
          return row.map((c: Cell) => {
            const w = cols.slice(ci, ci + c.span).reduce((a, x) => a + x, 0) || cols[ci] || 1000;
            ci += c.span;
            const inner = blocks(c.blocks.map((x) => (x.t === "p" && !x.align && c.align ? { ...x, align: c.align } : x)), w - tw(c.pad[1] + c.pad[3]), pxPerTw);
            return new TableCell({
              // клетката трябва да завършва с абзац (изискване на Word)
              children: inner.length && !(inner[inner.length - 1] instanceof Table) ? inner : [...inner, new Paragraph({ children: [], spacing: { before: 0, after: 0, line: 40, lineRule: LineRuleType.EXACT } })],
              columnSpan: c.span > 1 ? c.span : undefined,
              width: { size: w, type: WidthType.DXA },
              verticalAlign: c.valign === "center" ? VerticalAlign.CENTER : c.valign === "bottom" ? VerticalAlign.BOTTOM : VerticalAlign.TOP,
              margins: { top: tw(Math.min(c.pad[0], 12)), right: tw(Math.min(c.pad[1], 16)), bottom: tw(Math.min(c.pad[2], 12)), left: tw(Math.min(c.pad[3], 16)) },
              borders: { top: bd(c.top) ?? NONE, bottom: bd(c.bottom) ?? NONE, left: bd(c.left) ?? NONE, right: bd(c.right) ?? NONE },
              shading: c.shade ? { type: ShadingType.CLEAR, fill: c.shade.toUpperCase(), color: "auto" } : undefined,
            });
          });
        })(),
      })),
    }));
  }
  return out;
}

export async function buildDocx(model: DocModel, footer?: { text: string; pages: boolean; color: string }) {
  const pxPerTw = model.pageWidth / CONTENT_W;
  imgScale = Math.min(1, CONTENT_W / 15 / (model.pageWidth || 680));
  const body = blocks(model.blocks, CONTENT_W, pxPerTw);
  const foot = footer && (footer.text || footer.pages) ? new Footer({
    children: [new Paragraph({
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: footer.color.replace("#", "").toUpperCase(), space: 4 } },
      tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }],
      children: [
        new TextRun({ text: footer.text, size: 15, color: "64748B", font: FONT }),
        ...(footer.pages ? [new TextRun({ children: ["\tСтр. ", PageNumber.CURRENT, " от ", PageNumber.TOTAL_PAGES], size: 15, color: "64748B", font: FONT })] : []),
      ],
    })],
  }) : undefined;
  const doc = new Document({
    creator: "Счетоводство",
    fonts: await embeddedFonts(),
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_X, right: MARGIN_X, footer: 420 } } },
      footers: foot ? { default: foot } : undefined,
      children: body.length ? body : [new Paragraph({ children: [] })],
    }],
  });
  return Packer.toBuffer(doc);
}

/** Отваря страницата и я връща като Word файл. */
export async function renderDocx(origin: string, path: string, cookies: { name: string; value: string }[]) {
  const model = await withPrintPage(origin, path, cookies, async (page) => {
    // листът в браузъра да е широк колкото полето в Word (A4 без полетата = 680 px), за да пасват шрифтовете и колоните
    await page.setViewportSize({ width: 900, height: 1200 });
    const w = await page.evaluate(() => (document.querySelector("main .print-sheet, main article") ?? document.querySelector("main") ?? document.body).getBoundingClientRect().width);
    const target = Math.round(CONTENT_W / 15);
    if (w > target + 4) await page.setViewportSize({ width: Math.max(500, Math.round(900 - (w - target))), height: 1200 });
    return page.evaluate(extractDoc);
  });
  // колонтитулът (данни на фирмата и номер на страница) е само на документите на бланка
  const lh = model.letterhead ? await letterheadView().catch(() => null) : null;
  const footer = lh?.enabled ? { text: footerLine(lh), pages: lh.show.pages, color: validColor(lh.color) } : undefined;
  return buildDocx(model, footer);
}
