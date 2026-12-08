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
