// Многостраничен PDF с фактури: разделяне по страници и събиране на страниците, които са една фактура.
// Работи в браузъра (pdf-lib), за да се четат страниците едновременно и да не се качва целият файл наведнъж.

/** Резултат от разчитането на една страница, колкото е нужен за групирането. */
export type PageRead = {
  page: number;
  ok: boolean; // разчетена фактура (или продължение на фактура)
  continuation?: boolean;
  number?: string;
  party?: string; // ЕИК или име на другата фирма
};

const norm = (s?: string) => (s ?? "").replace(/\s/g, "").toUpperCase();

/**
 * Кои страници вървят заедно. Страница се присъединява към предишната фактура, ако е отбелязана като продължение
 * или носи същия номер от същата фирма (напр. „стр. 2 от 2“ с повторено заглавие, оригинал и копие).
 * Връща групи от номера на страници, по реда в документа; само разчетените страници влизат в групи.
 */
export function groupPages(reads: PageRead[]): number[][] {
  const groups: number[][] = [];
  let last: PageRead | null = null; // първата страница на текущата група
  let prevPage = -1;
  for (const r of [...reads].sort((a, b) => a.page - b.page)) {
    if (!r.ok) { last = null; prevPage = r.page; continue; }
    const adjacent = last && prevPage === r.page - 1;
    const same = !!last && !!norm(r.number) && norm(r.number) === norm(last.number) && (!norm(r.party) || !norm(last.party) || norm(r.party) === norm(last.party));
    if (adjacent && (r.continuation || same)) groups[groups.length - 1].push(r.page);
    else { groups.push([r.page]); last = r; }
    prevPage = r.page;
  }
  return groups;
}

/** „стр. 3“ или „стр. 3–4“ */
export const pagesLabel = (pages: number[]) => (pages.length ? `стр. ${pages[0]}${pages.length > 1 ? `–${pages[pages.length - 1]}` : ""}` : "");

/** Броят страници на PDF; 0, ако файлът не може да се отвори (тогава се чете цял, както досега). */
export async function pdfPageCount(bytes: ArrayBuffer): Promise<number> {
  try {
    const { PDFDocument } = await import("pdf-lib");
    return (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
  } catch { return 0; }
}

/** Нов PDF само с дадените страници (номера от 1). */
export async function pdfPages(bytes: ArrayBuffer, pages: number[]): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, pages.map((n) => n - 1))) out.addPage(p);
  return new Blob([(await out.save()) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

/** Пуска задачите най-много по `limit` едновременно. */
export function makePool(limit: number) {
  let active = 0;
  const queue: (() => Promise<void>)[] = [];
  const pump = () => {
    while (active < limit && queue.length) {
      const job = queue.shift()!;
      active++;
      job().catch(() => {}).finally(() => { active--; pump(); });
    }
  };
  return (job: () => Promise<void>) => { queue.push(job); pump(); };
}

// ---------- Увеличени части за по-точно разчитане ----------
// Изображенията към модела се смаляват до около 1568 точки по дългата страна; на цяла A4 страница
// ситните цифри се губят. Затова освен страницата пращаме горната и долната половина поотделно, в по-голям мащаб.
const MAX = 1568;

function toJpeg(c: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number): Promise<Blob | null> {
  const k = Math.min(1, MAX / Math.max(sw, sh));
  const o = document.createElement("canvas");
  o.width = Math.round(sw * k); o.height = Math.round(sh * k);
  const ctx = o.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, o.width, o.height);
  ctx.drawImage(c, sx, sy, sw, sh, 0, 0, o.width, o.height);
  return new Promise((r) => o.toBlob(r, "image/jpeg", 0.85));
}

/** Цялата страница като JPEG до 2000 точки по дългата страна: за сканирани страници моделите я четат по-добре от PDF. */
export function fullPage(c: HTMLCanvasElement): Promise<Blob | null> {
  const k = Math.min(1, 2000 / Math.max(c.width, c.height));
  const o = document.createElement("canvas");
  o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
  const ctx = o.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, o.width, o.height);
  ctx.drawImage(c, 0, 0, o.width, o.height);
  return new Promise((r) => o.toBlob(r, "image/jpeg", 0.88));
}

/** Горна и долна половина (с малко застъпване) на изображението в canvas. */
export async function halves(c: HTMLCanvasElement): Promise<Blob[]> {
  if (c.height < c.width * 1.1 || c.height < 1200) return []; // широк или малък документ: половините не помагат
  const h = Math.round(c.height * 0.56);
  const out = await Promise.all([toJpeg(c, 0, 0, c.width, h), toJpeg(c, 0, c.height - h, c.width, h)]);
  return out.filter((b): b is Blob => !!b);
}

/** Рисува страница от PDF (номер от 1) в canvas с ширина около 2400 точки. */
export async function renderPdfPage(bytes: ArrayBuffer, page: number): Promise<{ canvas: HTMLCanvasElement; hasText: boolean } | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
    const p = await doc.getPage(page);
    const v1 = p.getViewport({ scale: 1 });
    const vp = p.getViewport({ scale: Math.min(4, 2400 / v1.width) });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp }).promise;
    // има ли истински текст (PDF от програма) или е сканирано изображение
    const tc = await p.getTextContent().catch(() => null);
    const chars = (tc?.items ?? []).reduce((n, it) => n + ("str" in it ? it.str.trim().length : 0), 0);
    await doc.cleanup?.(); await doc.loadingTask?.destroy?.();
    return { canvas: c, hasText: chars > 80 };
  } catch { return null; }
}

/** Увеличените части за изображение (снимка). */
export async function imageHalves(f: Blob): Promise<Blob[]> {
  try {
    const bmp = await createImageBitmap(f);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d")!.drawImage(bmp, 0, 0);
    return halves(c);
  } catch { return []; }
}
