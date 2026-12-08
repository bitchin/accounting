// „Отпечатък“ на страница: по него се познава същата страница при повторно качване (в браузъра и на сървъра).
// Взема се от самото съдържание на страницата (текст и картинки), не от файла, затова е еднакъв
// за страницата в целия PDF и в отделения от нея едностраничен PDF.
import type { PDFDict, PDFObject } from "pdf-lib";

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

/** SHA-256 на байтовете (първите 32 знака). */
export async function sha(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return hex(await globalThis.crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>)).slice(0, 32);
}

/** Отпечатък на всяка страница на PDF; празен списък, ако файлът не може да се отвори. */
export async function pdfPageFingerprints(bytes: ArrayBuffer | Uint8Array): Promise<string[]> {
  try {
    const { PDFDocument, PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
    const ctx = doc.context;
    const look = (o: PDFObject | undefined) => (o instanceof PDFRef ? ctx.lookup(o) : o);
    const out: string[] = [];
    for (const page of doc.getPages()) {
      const parts: Uint8Array[] = [];
      const seen = new Set<PDFObject>();
      const add = (o: PDFObject | undefined, depth: number) => {
        const v = look(o);
        if (!v || seen.has(v) || depth > 4) return;
        seen.add(v);
        if (v instanceof PDFRawStream) { parts.push(v.contents); add(v.dict.get(PDFName.of("Resources")), depth + 1); return; }
        if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) add(v.get(i), depth + 1); return; }
      };
      add(page.node.Contents(), 0);
      // картинките и формите на страницата (сканираните страници са само картинка)
      const res = look(page.node.Resources()) as PDFDict | undefined;
      const xo = res instanceof PDFDict ? look(res.get(PDFName.of("XObject"))) : undefined;
      if (xo instanceof PDFDict) for (const [k, ref] of [...xo.entries()].sort((a, b) => a[0].asString().localeCompare(b[0].asString()))) { parts.push(new TextEncoder().encode(k.asString())); add(ref, 1); }
      const len = parts.reduce((s, p) => s + p.length, 0);
      const all = new Uint8Array(len + 8);
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      // размерът на страницата влиза в отпечатъка
      const { width, height } = page.getSize();
      new DataView(all.buffer).setFloat32(len, width); new DataView(all.buffer).setFloat32(len + 4, height);
      out.push(await sha(all));
    }
    return out;
  } catch { return []; }
}
