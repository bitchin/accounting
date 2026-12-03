// Електронни фактури по EN 16931: UBL 2.1 (Peppol BIS Billing 3.0). Износ и четене без външни пакети.

export type UblParty = { name: string; eik?: string | null; vatNo?: string | null; country?: string | null; address?: string | null; city?: string | null; postcode?: string | null; email?: string | null };
export type UblLine = { description: string; unit: string; qty: number; price: number; vat_rate: number; vat_reason: string | null; net: number; vat: number };
export type UblDoc = {
  number: string; date: string; due: string; docType: "invoice" | "credit" | "debit"; ref?: { number: string; date: string } | null;
  /** Дата на данъчното събитие, ако е различна от датата на издаване. */
  taxDate?: string | null;
  seller: UblParty; buyer: UblParty; lines: UblLine[]; iban?: string | null; bank?: string | null; note?: string;
  paymentMethod?: "bank" | "cash" | "card" | "other";
  /** Обратно начисляване (покупка) не се издава от нас; за продажби в ЕС на услуги ползваме AE. */
  sellerVatRegistered: boolean;
  /** Валута на документа (по подразбиране EUR). Ако е друга, сумите на редовете са в нея, а vatEur е ДДС в евро. */
  currency?: string; vatEur?: number;
  /** Референция на купувача (BT-10) и номер на поръчка (BT-13). Peppol иска поне едното. */
  buyerReference?: string | null; orderReference?: string | null;
  /** PDF изглед на фактурата, вграден в XML (BT-125). */
  pdf?: { base64: string; filename: string } | null;
};

const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amt = (c: number) => (c / 100).toFixed(2);
export const EU = ["EU", "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "EL", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];

// Мерни единици: UN/ECE Rec 20
const UNIT: Record<string, string> = { "бр.": "H87", "бр": "H87", "кг": "KGM", "кг.": "KGM", "л": "LTR", "л.": "LTR", "м": "MTR", "м.": "MTR", "м2": "MTK", "кв.м": "MTK", "ч": "HUR", "ч.": "HUR", "час": "HUR", "месец": "MON", "мес.": "MON", "ден": "DAY", "т": "TNE", "услуга": "C62", "к-т": "SET", "пакет": "XPK" };
export const unitCode = (u: string) => UNIT[u.trim().toLowerCase()] ?? "C62";
const UNIT_BACK: Record<string, string> = { H87: "бр.", C62: "бр.", KGM: "кг", LTR: "л", MTR: "м", MTK: "м2", HUR: "ч.", MON: "месец", DAY: "ден", TNE: "т", SET: "к-т", XPK: "пакет", EA: "бр." };
export const unitBack = (code: string) => UNIT_BACK[code] ?? "бр.";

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
export const EAS_VAT: Record<string, string> = { BG: "9926", AT: "9915", BE: "9925", CY: "9928", CZ: "9929", DE: "9930", EE: "9931", EL: "9933", GR: "9933", HR: "9934", IE: "9935", LU: "9938", LV: "9939", MT: "9943", NL: "9944", PL: "9945", PT: "9946", RO: "9947", SI: "9949", SK: "9950", ES: "9920", FR: "9957", IT: "0211", HU: "9910" };
const vatId = (p: UblParty) => (p.vatNo ? p.vatNo.replace(/\s/g, "").toUpperCase() : null);

/** withVat=false: без ДДС номера (категория O, BR-O-02). */
function partyXml(tag: "AccountingSupplierParty" | "AccountingCustomerParty", p: UblParty, withVat: boolean) {
  const vat = vatId(p);
  const c = ((p.country === "EU" ? vat?.slice(0, 2) : p.country) || "BG").toUpperCase();
  const eas = vat ? EAS_VAT[vat.slice(0, 2)] : undefined;
  const endpoint = eas ? `<cbc:EndpointID schemeID="${eas}">${esc(vat!)}</cbc:EndpointID>` : p.email ? `<cbc:EndpointID schemeID="EM">${esc(p.email)}</cbc:EndpointID>` : "";
  return `  <cac:${tag}>
    <cac:Party>${endpoint ? `
      ${endpoint}` : ""}${p.eik ? `
      <cac:PartyIdentification><cbc:ID>${esc(p.eik)}</cbc:ID></cac:PartyIdentification>` : ""}
      <cac:PartyName><cbc:Name>${esc(p.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>${p.address ? `
        <cbc:StreetName>${esc(p.address)}</cbc:StreetName>` : ""}${p.city ? `
        <cbc:CityName>${esc(p.city)}</cbc:CityName>` : ""}${p.postcode ? `
        <cbc:PostalZone>${esc(p.postcode)}</cbc:PostalZone>` : ""}
        <cac:Country><cbc:IdentificationCode>${esc(c === "EL" ? "GR" : c)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>${vat && withVat ? `
      <cac:PartyTaxScheme><cbc:CompanyID>${esc(vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}
      <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>${p.eik ? `<cbc:CompanyID>${esc(p.eik)}</cbc:CompanyID>` : ""}</cac:PartyLegalEntity>${p.email ? `
      <cac:Contact><cbc:ElectronicMail>${esc(p.email)}</cbc:ElectronicMail></cac:Contact>` : ""}
    </cac:Party>
  </cac:${tag}>`;
}

/**
 * UBL 2.1 Invoice (380), Debit (383 като Invoice) или CreditNote (381) по EN 16931 и Peppol BIS Billing 3.0.
 * Сумите в кредитното известие са положителни. Редът на елементите следва схемата на UBL.
 */
export function ublXml(d: UblDoc) {
  const credit = d.docType === "credit";
  const root = credit ? "CreditNote" : "Invoice";
  const sign = credit ? -1 : 1;
  const ccy = (d.currency || "EUR").toUpperCase();
  const buyerC = (d.buyer.country || "BG").toUpperCase();
  const lines = d.lines.map((l) => ({ ...l, net: l.net * sign, vat: l.vat * sign, cat: vatCategory(l, buyerC, d.sellerVatRegistered) }));
  // разбивка по категория и ставка
  const groups = new Map<string, { cat: ReturnType<typeof vatCategory>; rate: number; net: number; vat: number }>();
  for (const l of lines) {
    const k = `${l.cat.id}|${l.cat.id === "S" ? l.vat_rate : 0}`;
    const g = groups.get(k) ?? { cat: l.cat, rate: l.cat.id === "S" ? l.vat_rate : 0, net: 0, vat: 0 };
    g.net += l.net; g.vat += l.vat; groups.set(k, g);
  }
  const net = lines.reduce((s, l) => s + l.net, 0), vat = lines.reduce((s, l) => s + l.vat, 0);
  const anyO = lines.some((l) => l.cat.id === "O");
  const intra = lines.some((l) => l.cat.id === "K");
  const typeCode = credit ? "381" : d.docType === "debit" ? "383" : "380";
  const typeTag = credit ? "CreditNoteTypeCode" : "InvoiceTypeCode";
  const catXml = (c: ReturnType<typeof vatCategory>, rate: number, reasons = true) => `<cbc:ID>${c.id}</cbc:ID>${c.id === "O" ? "" : `<cbc:Percent>${rate}</cbc:Percent>`}${reasons && c.code && !["S", "Z"].includes(c.id) ? `<cbc:TaxExemptionReasonCode>${c.code}</cbc:TaxExemptionReasonCode>` : ""}${reasons && c.reason ? `<cbc:TaxExemptionReason>${esc(c.reason)}</cbc:TaxExemptionReason>` : ""}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = credit ? "CreditedQuantity" : "InvoicedQuantity";
  const delivery = d.taxDate || d.date;
  const sepa = ccy === "EUR" && !!d.iban && EU.includes(d.iban.slice(0, 2).toUpperCase());
  const buyerRef = d.buyerReference || (d.orderReference ? null : d.number);
  return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${esc(d.number)}</cbc:ID>
  <cbc:IssueDate>${d.date}</cbc:IssueDate>${credit ? "" : `
  <cbc:DueDate>${d.due}</cbc:DueDate>`}
  <cbc:${typeTag}>${typeCode}</cbc:${typeTag}>${d.note ? `
  <cbc:Note>${esc(d.note)}</cbc:Note>` : ""}${d.taxDate && d.taxDate !== d.date ? `
  <cbc:TaxPointDate>${d.taxDate}</cbc:TaxPointDate>` : ""}
  <cbc:DocumentCurrencyCode>${esc(ccy)}</cbc:DocumentCurrencyCode>${ccy !== "EUR" ? `
  <cbc:TaxCurrencyCode>EUR</cbc:TaxCurrencyCode>` : ""}${buyerRef ? `
  <cbc:BuyerReference>${esc(buyerRef)}</cbc:BuyerReference>` : ""}${d.orderReference ? `
  <cac:OrderReference><cbc:ID>${esc(d.orderReference)}</cbc:ID></cac:OrderReference>` : ""}${d.ref ? `
  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(d.ref.number)}</cbc:ID><cbc:IssueDate>${d.ref.date}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>` : ""}${d.pdf ? `
  <cac:AdditionalDocumentReference>
    <cbc:ID>${esc(d.number)}</cbc:ID>
    <cbc:DocumentDescription>Фактура (PDF)</cbc:DocumentDescription>
    <cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="${esc(d.pdf.filename)}">${d.pdf.base64}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment>
  </cac:AdditionalDocumentReference>` : ""}
${partyXml("AccountingSupplierParty", d.seller, !anyO)}
${partyXml("AccountingCustomerParty", d.buyer, !anyO)}
  <cac:Delivery>
    <cbc:ActualDeliveryDate>${delivery}</cbc:ActualDeliveryDate>${intra ? `
    <cac:DeliveryLocation><cac:Address><cac:Country><cbc:IdentificationCode>${esc(buyerC === "EL" ? "GR" : buyerC === "EU" ? (vatId(d.buyer)?.slice(0, 2) ?? "EU") : buyerC)}</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>` : ""}
  </cac:Delivery>${d.paymentMethod && d.paymentMethod !== "bank" ? `
  <cac:PaymentMeans><cbc:PaymentMeansCode>${d.paymentMethod === "cash" ? "10" : d.paymentMethod === "card" ? "48" : "1"}</cbc:PaymentMeansCode></cac:PaymentMeans>` : d.iban ? `
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>${sepa ? "58" : "30"}</cbc:PaymentMeansCode>
    <cbc:PaymentID>${esc(d.number)}</cbc:PaymentID>
    <cac:PayeeFinancialAccount><cbc:ID>${esc(d.iban.replace(/\s/g, ""))}</cbc:ID>${d.bank ? `<cbc:Name>${esc(d.bank)}</cbc:Name>` : ""}</cac:PayeeFinancialAccount>
  </cac:PaymentMeans>` : ""}${credit ? "" : `
  <cac:PaymentTerms><cbc:Note>Плащане до ${d.due.split("-").reverse().join(".")}</cbc:Note></cac:PaymentTerms>`}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${esc(ccy)}">${amt(vat)}</cbc:TaxAmount>
${[...groups.values()].map((g) => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${esc(ccy)}">${amt(g.net)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${esc(ccy)}">${amt(g.vat)}</cbc:TaxAmount>
      <cac:TaxCategory>${catXml(g.cat, g.rate)}</cac:TaxCategory>
    </cac:TaxSubtotal>`).join("\n")}
  </cac:TaxTotal>${ccy !== "EUR" ? `
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">${amt(Math.abs(d.vatEur ?? 0))}</cbc:TaxAmount>
  </cac:TaxTotal>` : ""}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${esc(ccy)}">${amt(net)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${esc(ccy)}">${amt(net)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${esc(ccy)}">${amt(net + vat)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${esc(ccy)}">${amt(net + vat)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${lines.map((l, i) => `  <cac:${lineTag}>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:${qtyTag} unitCode="${unitCode(l.unit)}">${Math.abs(l.qty)}</cbc:${qtyTag}>
    <cbc:LineExtensionAmount currencyID="${esc(ccy)}">${amt(l.net)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory>${catXml(l.cat, l.cat.id === "S" ? l.vat_rate : 0, false)}</cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${esc(ccy)}">${amt(Math.abs(l.price))}</cbc:PriceAmount></cac:Price>
  </cac:${lineTag}>`).join("\n")}
</${root}>
`;
}

// ---------- Четене на получена е-фактура (UBL или CII) ----------

export type ParsedLine = { description: string; unit: string; qty: number; price: number; net: number; vat_rate: number; vat_cat: string };
export type ParsedUbl = {
  format: "UBL" | "CII";
  docType: "invoice" | "credit" | "debit"; number: string; date: string; due: string; currency: string;
  seller: UblParty; buyer: UblParty; lines: ParsedLine[];
  /** Суми в центове във валутата на документа, винаги положителни. */
  net: number; vat: number; total: number; payable: number;
  /** ДДС в евро, ако документът е във валута и го посочва (BT-111). */
  vatEur: number | null;
  ref: string | null; iban: string | null; taxDate: string | null; note: string | null;
  /** Вграден PDF изглед (base64), ако има. */
  pdf: { base64: string; filename: string } | null;
};

/** Мини XML парсер: дърво от елементи без пространствата от имена (cbc:ID → ID). */
export type El = { name: string; attrs: Record<string, string>; children: El[]; text: string };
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
export const kid = (e: El | undefined, ...path: string[]): El | undefined => { let c = e; for (const p of path) c = c?.children.find((x) => x.name === p); return c; };
export const kids = (e: El | undefined, name: string) => e?.children.filter((x) => x.name === name) ?? [];
export const txt = (e: El | undefined, ...path: string[]) => (kid(e, ...path)?.text ?? "").trim();
const cents = (s: string) => Math.round((parseFloat(s.replace(",", ".")) || 0) * 100);
const normRate = (rate: number) => (rate > 0 ? Math.round(rate * 100) / 100 : 0);
const cleanEik = (eik: string | null, vatNo: string | null) => {
  let e = eik?.replace(/\s/g, "") || null;
  if (!e && vatNo?.toUpperCase().startsWith("BG")) e = vatNo.slice(2);
  if (e?.toUpperCase().startsWith("BG")) e = e.slice(2);
  return e;
};

function ublParty(p: El | undefined, fallback: string): UblParty {
  const vatNo = (kids(p, "PartyTaxScheme").map((x) => txt(x, "CompanyID")).find(Boolean) || null)?.replace(/\s/g, "").toUpperCase() ?? null;
  const country = txt(p, "PostalAddress", "Country", "IdentificationCode") || (vatNo ? vatNo.slice(0, 2) : "BG");
  const eik = cleanEik(txt(p, "PartyLegalEntity", "CompanyID") || txt(p, "PartyIdentification", "ID") || null, vatNo);
  const ep = kid(p, "EndpointID");
  return {
    name: (txt(p, "PartyLegalEntity", "RegistrationName") || txt(p, "PartyName", "Name") || fallback).slice(0, 200),
    eik, vatNo, country: country.toUpperCase(),
    address: [txt(p, "PostalAddress", "StreetName"), txt(p, "PostalAddress", "AdditionalStreetName")].filter(Boolean).join(", ") || null,
    city: txt(p, "PostalAddress", "CityName") || null, postcode: txt(p, "PostalAddress", "PostalZone") || null,
    email: txt(p, "Contact", "ElectronicMail") || (ep?.attrs.schemeID === "EM" ? ep.text.trim() : null),
  };
}

function parseUblDoc(doc: El): ParsedUbl {
  const credit = doc.name === "CreditNote";
  const tc = txt(doc, credit ? "CreditNoteTypeCode" : "InvoiceTypeCode");
  const docType = credit || tc === "381" ? "credit" : tc === "383" ? "debit" : "invoice";
  const currency = (txt(doc, "DocumentCurrencyCode") || "EUR").toUpperCase();
  const lines = kids(doc, credit ? "CreditNoteLine" : "InvoiceLine").map((l) => {
    const q = kid(l, credit ? "CreditedQuantity" : "InvoicedQuantity");
    const qty = Math.abs(parseFloat(q?.text ?? "1")) || 1;
    const net = Math.abs(cents(txt(l, "LineExtensionAmount")));
    const cat = kid(l, "Item", "ClassifiedTaxCategory");
    const priceTxt = txt(l, "Price", "PriceAmount");
    const base = parseFloat(txt(l, "Price", "BaseQuantity")) || 1;
    return {
      description: txt(l, "Item", "Name") || txt(l, "Item", "Description") || "—",
      unit: unitBack(q?.attrs.unitCode ?? ""), qty, net,
      price: priceTxt ? Math.abs(Math.round(cents(priceTxt) / base)) : Math.round(net / qty),
      vat_rate: normRate(parseFloat(txt(cat, "Percent")) || 0), vat_cat: txt(cat, "ID") || "S",
    };
  });
  const mt = kid(doc, "LegalMonetaryTotal");
  const totals = kids(doc, "TaxTotal");
  const vatIn = (c: string) => totals.map((t) => kid(t, "TaxAmount")).find((a) => (a?.attrs.currencyID ?? currency).toUpperCase() === c);
  const net = Math.abs(cents(txt(mt, "TaxExclusiveAmount") || txt(mt, "LineExtensionAmount")));
  const total = Math.abs(cents(txt(mt, "TaxInclusiveAmount") || txt(mt, "PayableAmount")));
  const vatEl = vatIn(currency);
  const eurEl = currency !== "EUR" ? vatIn("EUR") : undefined;
  const att = kids(doc, "AdditionalDocumentReference").map((r) => kid(r, "Attachment", "EmbeddedDocumentBinaryObject")).find((b) => b?.attrs.mimeCode === "application/pdf");
  return {
    format: "UBL", docType, number: txt(doc, "ID"), date: txt(doc, "IssueDate"),
    due: txt(doc, "DueDate") || txt(doc, "PaymentMeans", "PaymentDueDate") || txt(doc, "IssueDate"), currency,
    seller: ublParty(kid(doc, "AccountingSupplierParty", "Party"), "Неизвестен доставчик"),
    buyer: ublParty(kid(doc, "AccountingCustomerParty", "Party"), "Неизвестен купувач"),
    lines, net, vat: vatEl ? Math.abs(cents(vatEl.text)) : total - net, total,
    payable: Math.abs(cents(txt(mt, "PayableAmount") || txt(mt, "TaxInclusiveAmount"))),
    vatEur: eurEl ? Math.abs(cents(eurEl.text)) : null,
    ref: txt(doc, "BillingReference", "InvoiceDocumentReference", "ID") || null,
    iban: txt(doc, "PaymentMeans", "PayeeFinancialAccount", "ID") || null,
    taxDate: txt(doc, "TaxPointDate") || txt(doc, "Delivery", "ActualDeliveryDate") || null,
    note: txt(doc, "Note") || null,
    pdf: att?.text.trim() ? { base64: att.text.replace(/\s/g, ""), filename: att.attrs.filename || "faktura.pdf" } : null,
  };
}

/** CII дата формат 102: 20261128 → 2026-11-28. */
const ciiDate = (e: El | undefined) => {
  const s = txt(e, "DateTimeString") || (e?.text ?? "").trim();
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s.slice(0, 10);
};

function ciiParty(p: El | undefined, fallback: string): UblParty {
  const regs = kids(p, "SpecifiedTaxRegistration").map((r) => kid(r, "ID")).filter(Boolean) as El[];
  const vatNo = (regs.find((r) => r.attrs.schemeID === "VA")?.text.trim() || null)?.replace(/\s/g, "").toUpperCase() ?? null;
  const country = txt(p, "PostalTradeAddress", "CountryID") || (vatNo ? vatNo.slice(0, 2) : "BG");
  const eik = cleanEik(txt(p, "SpecifiedLegalOrganization", "ID") || txt(p, "ID") || null, vatNo);
  return {
    name: (txt(p, "Name") || fallback).slice(0, 200), eik, vatNo, country: country.toUpperCase(),
    address: [txt(p, "PostalTradeAddress", "LineOne"), txt(p, "PostalTradeAddress", "LineTwo")].filter(Boolean).join(", ") || null,
    city: txt(p, "PostalTradeAddress", "CityName") || null, postcode: txt(p, "PostalTradeAddress", "PostcodeCode") || null,
    email: txt(p, "URIUniversalCommunication", "URIID") || txt(p, "DefinedTradeContact", "EmailURIUniversalCommunication", "URIID") || null,
  };
}

/** UN/CEFACT Cross Industry Invoice (CII D16B), който EN 16931 също приема (Factur-X, ZUGFeRD, XRechnung). */
function parseCiiDoc(doc: El): ParsedUbl {
  const ed = kid(doc, "ExchangedDocument");
  const tx = kid(doc, "SupplyChainTradeTransaction");
  const ag = kid(tx, "ApplicableHeaderTradeAgreement");
  const st = kid(tx, "ApplicableHeaderTradeSettlement");
  const sum = kid(st, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const tc = txt(ed, "TypeCode");
  const currency = (txt(st, "InvoiceCurrencyCode") || "EUR").toUpperCase();
  const lines = kids(tx, "IncludedSupplyChainTradeLineItem").map((l) => {
    const q = kid(l, "SpecifiedLineTradeDelivery", "BilledQuantity");
    const qty = Math.abs(parseFloat(q?.text ?? "1")) || 1;
    const ls = kid(l, "SpecifiedLineTradeSettlement");
    const net = Math.abs(cents(txt(ls, "SpecifiedTradeSettlementLineMonetarySummation", "LineTotalAmount")));
    const pr = kid(l, "SpecifiedLineTradeAgreement", "NetPriceProductTradePrice");
    const base = parseFloat(txt(pr, "BasisQuantity")) || 1;
    const tax = kid(ls, "ApplicableTradeTax");
    return {
      description: txt(l, "SpecifiedTradeProduct", "Name") || txt(l, "SpecifiedTradeProduct", "Description") || "—",
      unit: unitBack(q?.attrs.unitCode ?? ""), qty, net,
      price: txt(pr, "ChargeAmount") ? Math.abs(Math.round(cents(txt(pr, "ChargeAmount")) / base)) : Math.round(net / qty),
      vat_rate: normRate(parseFloat(txt(tax, "RateApplicablePercent")) || 0), vat_cat: txt(tax, "CategoryCode") || "S",
    };
  });
  const taxAmts = kids(sum, "TaxTotalAmount");
  const vatEl = taxAmts.find((a) => (a.attrs.currencyID ?? currency).toUpperCase() === currency) ?? taxAmts[0];
  const eurEl = currency !== "EUR" ? taxAmts.find((a) => a.attrs.currencyID?.toUpperCase() === "EUR") : undefined;
  const net = Math.abs(cents(txt(sum, "TaxBasisTotalAmount") || txt(sum, "LineTotalAmount")));
  const total = Math.abs(cents(txt(sum, "GrandTotalAmount")));
  const due = ciiDate(kid(st, "SpecifiedTradePaymentTerms", "DueDateDateTime"));
  const date = ciiDate(kid(ed, "IssueDateTime"));
  return {
    format: "CII", docType: tc === "381" ? "credit" : tc === "383" ? "debit" : "invoice",
    number: txt(ed, "ID"), date, due: due || date, currency,
    seller: ciiParty(kid(ag, "SellerTradeParty"), "Неизвестен доставчик"),
    buyer: ciiParty(kid(ag, "BuyerTradeParty"), "Неизвестен купувач"),
    lines, net, vat: vatEl ? Math.abs(cents(vatEl.text)) : total - net, total,
    payable: Math.abs(cents(txt(sum, "DuePayableAmount") || txt(sum, "GrandTotalAmount"))),
    vatEur: eurEl ? Math.abs(cents(eurEl.text)) : null,
    ref: txt(st, "InvoiceReferencedDocument", "IssuerAssignedID") || null,
    iban: txt(st, "SpecifiedTradeSettlementPaymentMeans", "PayeePartyCreditorFinancialAccount", "IBANID") || null,
    taxDate: ciiDate(kid(tx, "ApplicableHeaderTradeDelivery", "ActualDeliverySupplyChainEvent", "OccurrenceDateTime")) || null,
    note: txt(ed, "IncludedNote", "Content") || null, pdf: null,
  };
}

/** Чете получена е-фактура: UBL (Invoice/CreditNote) или CII (CrossIndustryInvoice). */
export function parseUbl(xml: string): ParsedUbl {
  const top = parseXml(xml.replace(/^﻿/, "")).children.find((c) => ["Invoice", "CreditNote", "CrossIndustryInvoice"].includes(c.name));
  if (!top) throw new Error("Файлът не е електронна фактура. Очаква се UBL (Invoice или CreditNote) или CII (CrossIndustryInvoice).");
  return top.name === "CrossIndustryInvoice" ? parseCiiDoc(top) : parseUblDoc(top);
}
export const parseEinvoiceXml = parseUbl;
