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
      const vp = pg.getViewport({ scale: width / pg.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pg.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
      if (!blob) throw new Error("render");
      return URL.createObjectURL(blob);
    })();
    p.catch(() => cache!.delete(k));
    cache.set(k, p);
  }
  return p;
}
