// Чете получен файл с е-фактура: XML (UBL или CII) или PDF с вграден XML (Factur-X, ZUGFeRD, XRechnung, Peppol PDF).
import { inflateSync } from "node:zlib";
import { parseUbl, type ParsedUbl } from "./ubl.ts";

/** Намира вградения XML на е-фактура в PDF (потоците с /EmbeddedFile, компресирани с FlateDecode). */
export function xmlFromPdf(buf: Uint8Array): string | null {
  const s = Buffer.from(buf).toString("latin1");
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  const found: string[] = [];
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf("endstream", start);
    if (end < 0) break;
    const dictStart = s.lastIndexOf("obj", m.index);
    const dict = dictStart >= 0 ? s.slice(dictStart, m.index) : "";
    re.lastIndex = end + 9;
    if (!/\/EmbeddedFile|\/Subtype\s*\/(text#2Fxml|application#2Fxml)/.test(dict) && !/\/Filter\s*\/FlateDecode/.test(dict)) continue;
    let raw = Buffer.from(s.slice(start, end).replace(/\r?\n$/, ""), "latin1");
    if (/\/FlateDecode/.test(dict)) {
      try { raw = inflateSync(raw); } catch { try { raw = inflateSync(raw.subarray(0, raw.length - 1)); } catch { continue; } }
    }
    const text = raw.toString("utf8");
    if (/<(\w+:)?(Invoice|CreditNote|CrossIndustryInvoice)[\s>]/.test(text.slice(0, 4000))) found.push(text);
  }
  return found[0] ?? null;
}

export type ReadResult = { xml: string; parsed: ParsedUbl; source: "XML" | "PDF" };

/** Чете файла и връща XML и разчетените данни. Хвърля грешка с обяснение на български. */
export function readEinvoiceFile(name: string, buf: Uint8Array): ReadResult {
  const head = Buffer.from(buf.subarray(0, 5)).toString("latin1");
  let xml: string, source: ReadResult["source"] = "XML";
  if (head === "%PDF-") {
    const x = xmlFromPdf(buf);
    if (!x) throw new Error(`В PDF файла „${name}“ няма вградена електронна фактура. Това е обикновен PDF. Можете да го снимате или качите в „Снимай фактура“, за да се разчете.`);
    xml = x; source = "PDF";
  } else {
    xml = Buffer.from(buf).toString("utf8");
    if (!xml.trimStart().startsWith("<")) throw new Error(`Файлът „${name}“ не е XML или PDF.`);
  }
  return { xml, parsed: parseUbl(xml), source };
}
