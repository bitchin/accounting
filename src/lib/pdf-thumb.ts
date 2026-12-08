// Картинка на страница от PDF в браузъра (pdf.js), за да се вижда коя фактура е на кой ред при качване.
// Само за клиента: зарежда се при първа нужда, файлът не се праща никъде.
import type { PDFDocumentProxy } from "pdfjs-dist";

let lib: Promise<typeof import("pdfjs-dist")> | null = null;
function pdfjs() {
  lib ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    if (!m.GlobalWorkerOptions.workerSrc) m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m as typeof import("pdfjs-dist");
  });
  return lib;
}

const docs = new WeakMap<ArrayBuffer, Promise<PDFDocumentProxy>>();
const done = new WeakMap<ArrayBuffer, Map<string, Promise<string>>>();

function open(bytes: ArrayBuffer) {
  let d = docs.get(bytes);
  if (!d) {
    // pdf.js взима буфера за себе си, затова получава копие
    d = pdfjs().then((m) => m.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise);
    docs.set(bytes, d);
  }
  return d;
}

/** Адрес на JPEG картинка на страница `page` (от 1) с ширина `width` пиксела. Помни готовите. */
export function pageImage(bytes: ArrayBuffer, page: number, width: number): Promise<string> {
  let cache = done.get(bytes);
  if (!cache) { cache = new Map(); done.set(bytes, cache); }
  const k = `${page}@${width}`;
  let p = cache.get(k);
  if (!p) {
    p = (async () => {
      const pg = await (await open(bytes)).getPage(page);
      return URL.createObjectURL(await jpeg(pg, width / pg.getViewport({ scale: 1 }).width));
    })();
    p.catch(() => cache!.delete(k));
    cache.set(k, p);
  }
  return p;
}

type Page = Awaited<ReturnType<PDFDocumentProxy["getPage"]>>;

/** Страницата като JPEG в даден мащаб (1 = 72 dpi). */
async function jpeg(pg: Page, scale: number): Promise<Blob> {
  const vp = pg.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pg.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.88));
  if (!blob) throw new Error("render");
  return blob;
}

const LONG_SIDE = 2000; // пиксела по дългата страна: достатъчно за дребния текст, без да е тежко

/**
 * Картини на страниците на сканиран PDF (без текст в него), за разчитане. Изкуственият интелект чете PDF-а
 * в ниска резолюция и пропуска номера, датата и ЕИК; от картина в пълен размер ги чете правилно.
 * За PDF с истински текст връща [] и се праща самият файл.
 */
export async function scanImages(blob: Blob, max = 8): Promise<Blob[]> {
  const m = await pdfjs();
  const doc = await m.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  try {
    const n = Math.min(doc.numPages, max);
    const pages: Page[] = [];
    let chars = 0;
    for (let i = 1; i <= n; i++) {
      const pg = await doc.getPage(i);
      pages.push(pg);
      for (const it of (await pg.getTextContent()).items) if ("str" in it) chars += it.str.replace(/\s/g, "").length;
    }
    if (chars >= 80 * n) return [];
    const out: Blob[] = [];
    for (const pg of pages) {
      const v = pg.getViewport({ scale: 1 });
      out.push(await jpeg(pg, LONG_SIDE / Math.max(v.width, v.height)));
    }
    return out;
  } finally { void doc.loadingTask.destroy(); }
}
