// Електронни фактури по EN 16931: UBL 2.1 (Peppol BIS Billing 3.0). Износ и четене без външни пакети.

export type UblParty = { name: string; eik?: string | null; vatNo?: string | null; country?: string | null; address?: string | null; email?: string | null };
export type UblLine = { description: string; unit: string; qty: number; price: number; vat_rate: number; vat_reason: string | null; net: number; vat: number };
export type UblDoc = {
  number: string; date: string; due: string; docType: "invoice" | "credit" | "debit"; ref?: { number: string; date: string } | null;
  /** Дата на данъчното събитие, ако е различна от датата на издаване. */
  taxDate?: string | null;
  seller: UblParty; buyer: UblParty; lines: UblLine[]; iban?: string | null; bank?: string | null; note?: string;
  /** Обратно начисляване (покупка) не се издава от нас; за продажби в ЕС на услуги ползваме AE. */
  sellerVatRegistered: boolean;
};

const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amt = (c: number) => (c / 100).toFixed(2);
const EU = ["EU", "AT", "BE", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "EL", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];

// Мерни единици: UN/ECE Rec 20
const UNIT: Record<string, string> = { "бр.": "H87", "бр": "H87", "кг": "KGM", "кг.": "KGM", "л": "LTR", "л.": "LTR", "м": "MTR", "м.": "MTR", "м2": "MTK", "кв.м": "MTK", "ч": "HUR", "ч.": "HUR", "час": "HUR", "месец": "MON", "мес.": "MON", "ден": "DAY", "т": "TNE", "услуга": "C62", "к-т": "SET", "пакет": "XPK" };
export const unitCode = (u: string) => UNIT[u.trim().toLowerCase()] ?? "C62";
const UNIT_BACK: Record<string, string> = { H87: "бр.", C62: "бр.", KGM: "кг", LTR: "л", MTR: "м", MTK: "м2", HUR: "ч.", MON: "месец", DAY: "ден", TNE: "т", SET: "к-т", XPK: "пакет", EA: "бр." };

/** Категория по UNCL5305 и основание за освобождаване. */
export function vatCategory(l: Pick<UblLine, "vat_rate" | "vat_reason">, buyerCountry: string, sellerVatRegistered: boolean): { id: string; reason?: string; code?: string } {
  if (!sellerVatRegistered) return { id: "O", reason: "Не е регистриран по ЗДДС, чл. 113, ал. 9 ЗДДС", code: "VATEX-EU-O" };
  if (l.vat_rate > 0) return { id: "S" };
  switch (l.vat_reason) {
    case "vod": return { id: "K", reason: "Вътреобщностна доставка, чл. 53, ал. 1 ЗДДС", code: "VATEX-EU-IC" };
    case "export": return { id: "G", reason: "Износ, чл. 28 ЗДДС", code: "VATEX-EU-G" };
    case "exempt": return { id: "E", reason: "Освободена доставка, чл. 39–50 ЗДДС", code: "VATEX-EU-132" };
    case "nonreg": return { id: "O", reason: "Не е регистриран по ЗДДС, чл. 113, ал. 9 ЗДДС", code: "VATEX-EU-O" };
    default:
      if (buyerCountry !== "BG" && EU.includes(buyerCountry)) return { id: "AE", reason: "Обратно начисляване, чл. 21, ал. 2 ЗДДС", code: "VATEX-EU-AE" };
      return { id: "Z" };
  }
}

// Peppol EAS кодове за ДДС номер по държава
const EAS_VAT: Record<string, string> = { BG: "9926", AT: "9915", BE: "9925", CY: "9928", CZ: "9929", DE: "9930", EE: "9931", EL: "9933", GR: "9933", HR: "9934", IE: "9935", LU: "9938", LV: "9939", MT: "9943", NL: "9944", PL: "9945", PT: "9946", RO: "9947", SI: "9949", SK: "9950", ES: "9920", FR: "9957", IT: "0211", HU: "9910" };
const vatId = (p: UblParty) => (p.vatNo ? p.vatNo.replace(/\s/g, "").toUpperCase() : null);

function partyXml(tag: "AccountingSupplierParty" | "AccountingCustomerParty", p: UblParty) {
  const vat = vatId(p);
  const c = ((p.country === "EU" ? vat?.slice(0, 2) : p.country) || "BG").toUpperCase();
  return `  <cac:${tag}>
    <cac:Party>${vat && EAS_VAT[vat.slice(0, 2)] ? `
      <cbc:EndpointID schemeID="${EAS_VAT[vat.slice(0, 2)]}">${esc(vat)}</cbc:EndpointID>` : p.email ? `
      <cbc:EndpointID schemeID="EM">${esc(p.email)}</cbc:EndpointID>` : ""}${p.eik ? `
      <cac:PartyIdentification><cbc:ID>${esc(p.eik)}</cbc:ID></cac:PartyIdentification>` : ""}
      <cac:PartyName><cbc:Name>${esc(p.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>${p.address ? `
        <cbc:StreetName>${esc(p.address)}</cbc:StreetName>` : ""}
        <cac:Country><cbc:IdentificationCode>${esc(c === "EL" ? "GR" : c)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>${vat ? `
      <cac:PartyTaxScheme><cbc:CompanyID>${esc(vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}
      <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>${p.eik ? `<cbc:CompanyID>${esc(p.eik)}</cbc:CompanyID>` : ""}</cac:PartyLegalEntity>
    </cac:Party>
  </cac:${tag}>`;
}

/** UBL 2.1 Invoice (380), Debit (383 като Invoice) или CreditNote (381). Сумите в кредитното известие са положителни. */
export function ublXml(d: UblDoc) {
  const credit = d.docType === "credit";
  const root = credit ? "CreditNote" : "Invoice";
  const sign = credit ? -1 : 1;
  const buyerC = (d.buyer.country || "BG").toUpperCase();
  const lines = d.lines.map((l) => ({ ...l, net: l.net * sign, vat: l.vat * sign, cat: vatCategory(l, buyerC, d.sellerVatRegistered) }));
  // разбивка по категория и ставка
  const groups = new Map<string, { cat: ReturnType<typeof vatCategory>; rate: number; net: number; vat: number }>();
  for (const l of lines) {
    const k = `${l.cat.id}|${l.vat_rate}`;
    const g = groups.get(k) ?? { cat: l.cat, rate: l.cat.id === "S" ? l.vat_rate : 0, net: 0, vat: 0 };
    g.net += l.net; g.vat += l.vat; groups.set(k, g);
  }
  const net = lines.reduce((s, l) => s + l.net, 0), vat = lines.reduce((s, l) => s + l.vat, 0);
  const typeCode = credit ? "381" : d.docType === "debit" ? "383" : "380";
  const catXml = (c: ReturnType<typeof vatCategory>, rate: number, ind = "") => `${ind}<cbc:ID>${c.id}</cbc:ID>${c.id === "O" ? "" : `<cbc:Percent>${rate}</cbc:Percent>`}${c.code && !["S", "Z"].includes(c.id) ? `<cbc:TaxExemptionReasonCode>${c.code}</cbc:TaxExemptionReasonCode>` : ""}${c.reason ? `<cbc:TaxExemptionReason>${esc(c.reason)}</cbc:TaxExemptionReason>` : ""}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = credit ? "CreditedQuantity" : "InvoicedQuantity";
  return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${esc(d.number)}</cbc:ID>
  <cbc:IssueDate>${d.date}</cbc:IssueDate>${credit ? "" : `
  <cbc:DueDate>${d.due}</cbc:DueDate>`}
  <cbc:${credit ? "CreditNoteTypeCode" : "InvoiceTypeCode"}>${typeCode}</cbc:${credit ? "CreditNoteTypeCode" : "InvoiceTypeCode"}>${d.note ? `
  <cbc:Note>${esc(d.note)}</cbc:Note>` : ""}${d.taxDate ? `
  <cbc:TaxPointDate>${d.taxDate}</cbc:TaxPointDate>` : ""}
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>${d.ref ? `
  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(d.ref.number)}</cbc:ID><cbc:IssueDate>${d.ref.date}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>` : ""}
${partyXml("AccountingSupplierParty", d.seller)}
${partyXml("AccountingCustomerParty", d.buyer)}${d.iban ? `
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cbc:PaymentID>${esc(d.number)}</cbc:PaymentID>
    <cac:PayeeFinancialAccount><cbc:ID>${esc(d.iban.replace(/\s/g, ""))}</cbc:ID>${d.bank ? `<cbc:Name>${esc(d.bank)}</cbc:Name>` : ""}</cac:PayeeFinancialAccount>
  </cac:PaymentMeans>` : ""}${credit ? "" : `
  <cac:PaymentTerms><cbc:Note>Плащане до ${d.due.split("-").reverse().join(".")}</cbc:Note></cac:PaymentTerms>`}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">${amt(vat)}</cbc:TaxAmount>
${[...groups.values()].map((g) => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">${amt(g.net)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">${amt(g.vat)}</cbc:TaxAmount>
      <cac:TaxCategory>${catXml(g.cat, g.rate)}</cac:TaxCategory>
    </cac:TaxSubtotal>`).join("\n")}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">${amt(net)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">${amt(net)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">${amt(net + vat)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">${amt(net + vat)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${lines.map((l, i) => `  <cac:${lineTag}>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:${qtyTag} unitCode="${unitCode(l.unit)}">${Math.abs(l.qty)}</cbc:${qtyTag}>
    <cbc:LineExtensionAmount currencyID="EUR">${amt(l.net)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory>${catXml(l.cat, l.cat.id === "S" ? l.vat_rate : 0).replace(/<cbc:TaxExemptionReason(Code)?>[^<]*<\/cbc:TaxExemptionReason(Code)?>/g, "")}</cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">${amt(Math.abs(l.qty) ? Math.abs(l.net) / Math.abs(l.qty) : l.price)}</cbc:PriceAmount></cac:Price>
  </cac:${lineTag}>`).join("\n")}
</${root}>
`;
}

// ---------- Четене на получена UBL фактура ----------

export type ParsedUbl = {
  docType: "invoice" | "credit" | "debit"; number: string; date: string; due: string; currency: string;
  seller: UblParty; lines: { description: string; unit: string; qty: number; price: number; vat_rate: number; vat_cat: string }[];
  net: number; vat: number; total: number; ref: string | null;
};

/** Мини XML парсер: дърво от елементи без пространствата от имена (cbc:ID → ID). */
type El = { name: string; attrs: Record<string, string>; children: El[]; text: string };
export function parseXml(src: string): El {
  const root: El = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: El[] = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
  const local = (n: string) => n.includes(":") ? n.slice(n.indexOf(":") + 1) : n;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of (m[4] ?? "").matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[local(a[1])] = unesc(a[2] ?? a[3] ?? "");
      const el: El = { name: local(m[3]), attrs, children: [], text: "" };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6] !== undefined) top.text += unesc(m[6]);
  }
  return root;
}
const kid = (e: El | undefined, ...path: string[]): El | undefined => { let c = e; for (const p of path) c = c?.children.find((x) => x.name === p); return c; };
const kids = (e: El | undefined, name: string) => e?.children.filter((x) => x.name === name) ?? [];
const txt = (e: El | undefined, ...path: string[]) => (kid(e, ...path)?.text ?? "").trim();
const cents = (s: string) => Math.round((parseFloat(s.replace(",", ".")) || 0) * 100);

export function parseUbl(xml: string): ParsedUbl {
  const doc = parseXml(xml).children.find((c) => c.name === "Invoice" || c.name === "CreditNote");
  if (!doc) throw new Error("Файлът не е UBL фактура (липсва Invoice или CreditNote).");
  const credit = doc.name === "CreditNote";
  const tc = txt(doc, credit ? "CreditNoteTypeCode" : "InvoiceTypeCode");
  const docType = credit || tc === "381" ? "credit" : tc === "383" ? "debit" : "invoice";
  const sp = kid(doc, "AccountingSupplierParty", "Party");
  const vatNo = txt(sp, "PartyTaxScheme", "CompanyID") || null;
  const country = txt(sp, "PostalAddress", "Country", "IdentificationCode") || (vatNo ? vatNo.slice(0, 2) : "BG");
  let eik = txt(sp, "PartyLegalEntity", "CompanyID") || txt(sp, "PartyIdentification", "ID") || null;
  if (!eik && vatNo?.toUpperCase().startsWith("BG")) eik = vatNo.slice(2);
  if (eik?.toUpperCase().startsWith("BG")) eik = eik.slice(2);
  const name = txt(sp, "PartyLegalEntity", "RegistrationName") || txt(sp, "PartyName", "Name") || "Неизвестен доставчик";
  const lines = kids(doc, credit ? "CreditNoteLine" : "InvoiceLine").map((l) => {
    const q = kid(l, credit ? "CreditedQuantity" : "InvoicedQuantity");
    const qty = Math.abs(parseFloat(q?.text ?? "1")) || 1;
    const net = Math.abs(cents(txt(l, "LineExtensionAmount")));
    const cat = kid(l, "Item", "ClassifiedTaxCategory");
    const rate = Math.round(parseFloat(txt(cat, "Percent")) || 0);
    const priceTxt = txt(l, "Price", "PriceAmount");
    return {
      description: txt(l, "Item", "Name") || txt(l, "Item", "Description") || "—",
      unit: UNIT_BACK[q?.attrs.unitCode ?? ""] ?? "бр.", qty,
      price: priceTxt ? Math.abs(cents(priceTxt)) : Math.round(net / qty),
      vat_rate: [20, 9, 0].includes(rate) ? rate : rate > 0 ? 20 : 0, vat_cat: txt(cat, "ID") || "S",
    };
  });
  const mt = kid(doc, "LegalMonetaryTotal");
  const total = Math.abs(cents(txt(mt, "TaxInclusiveAmount") || txt(mt, "PayableAmount")));
  const net = Math.abs(cents(txt(mt, "TaxExclusiveAmount") || txt(mt, "LineExtensionAmount")));
  return {
    docType, number: txt(doc, "ID"), date: txt(doc, "IssueDate"), due: txt(doc, "DueDate") || txt(doc, "PaymentMeans", "PaymentDueDate") || txt(doc, "IssueDate"),
    currency: txt(doc, "DocumentCurrencyCode") || "EUR", seller: { name: name.slice(0, 200), eik, vatNo, country: country.toUpperCase() },
    lines, net, vat: total - net, total, ref: txt(doc, "BillingReference", "InvoiceDocumentReference", "ID") || null,
  };
}
