// Проверка на електронна фактура (UBL 2.1) по основните правила на EN 16931 и Peppol BIS Billing 3.0,
// плюс българските изисквания (10-цифрен номер, основание за 0% и известия с препратка към фактурата).
// Не замества официалния валидатор (Schematron), но хваща грешките, заради които получателят би върнал файла.
// Без външни зависимости, за да се тества направо с node (npm test).
import { kid, kids, parseXml, txt, type El } from "./ubl.ts";

export type Issue = { file: string; line?: number; field?: string; level: "error" | "warn"; msg: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const num = (s: string) => (s === "" ? NaN : Number(s));
const c = (s: string) => Math.round(num(s) * 100);
const fmt = (n: number) => (n / 100).toFixed(2).replace(".", ",");
const EXEMPT = ["E", "AE", "K", "G", "O"];
const CATS = ["S", "Z", "E", "AE", "K", "G", "O", "L", "M"];
const TYPE_CODES = ["380", "381", "383", "384", "386", "389", "393", "395", "396", "326", "751", "875", "876", "877", "71", "102", "218", "219", "331", "382", "553", "817", "870", "872", "780", "308", "389"];

function ibanOk(raw: string) {
  const s = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

/** Проверява UBL XML. Връща списък с грешки (файлът ще бъде върнат) и предупреждения. */
export function checkUbl(xml: string, file = "XML"): Issue[] {
  const out: Issue[] = [];
  const err = (field: string, msg: string, line?: number) => out.push({ file, field, level: "error", msg, line });
  const warn = (field: string, msg: string, line?: number) => out.push({ file, field, level: "warn", msg, line });
  let doc: El | undefined;
  try { doc = parseXml(xml).children.find((x) => x.name === "Invoice" || x.name === "CreditNote"); } catch { /* по-долу */ }
  if (!doc) { err("Invoice", "Файлът не е UBL фактура или кредитно известие."); return out; }
  const credit = doc.name === "CreditNote";

  // Заглавие
  const cust = txt(doc, "CustomizationID");
  if (!cust) err("BT-24", "Липсва идентификатор на спецификацията (CustomizationID).");
  else if (!cust.startsWith("urn:cen.eu:en16931:2017")) warn("BT-24", `Спецификацията „${cust}“ не е EN 16931.`);
  if (!txt(doc, "ProfileID")) warn("BT-23", "Липсва бизнес процес (ProfileID). Peppol го изисква.");
  const id = txt(doc, "ID");
  if (!id) err("BT-1", "Липсва номер на фактурата.");
  const issue = txt(doc, "IssueDate");
  if (!validDate(issue)) err("BT-2", `Невалидна дата на издаване „${issue}“ (очаква се ГГГГ-ММ-ДД).`);
  const due = txt(doc, "DueDate") || txt(doc, "PaymentMeans", "PaymentDueDate");
  if (due && !validDate(due)) err("BT-9", `Невалиден падеж „${due}“.`);
  else if (due && validDate(issue) && due < issue) warn("BT-9", "Падежът е преди датата на издаване.");
  const type = txt(doc, credit ? "CreditNoteTypeCode" : "InvoiceTypeCode");
  if (!type) err("BT-3", "Липсва вид на документа (TypeCode).");
  else if (!TYPE_CODES.includes(type)) err("BT-3", `Непознат вид на документа ${type}.`);
  const ccy = txt(doc, "DocumentCurrencyCode").toUpperCase();
  if (!/^[A-Z]{3}$/.test(ccy)) err("BT-5", "Липсва или е невалиден кодът на валутата.");
  const taxCcy = txt(doc, "TaxCurrencyCode").toUpperCase();
  if (taxCcy && taxCcy === ccy) warn("BT-6", "Валутата за ДДС е същата като валутата на документа; полето е излишно.");
  if (!txt(doc, "BuyerReference") && !txt(doc, "OrderReference", "ID"))
    err("BT-10", "Липсва референция на купувача или номер на поръчка. Мрежата Peppol изисква поне едното (PEPPOL-EN16931-R003).");
  const taxPoint = txt(doc, "TaxPointDate");
  if (taxPoint && !validDate(taxPoint)) err("BT-7", `Невалидна дата на данъчното събитие „${taxPoint}“.`);

  // Страни
  const seller = kid(doc, "AccountingSupplierParty", "Party"), buyer = kid(doc, "AccountingCustomerParty", "Party");
  const name = (p: El | undefined) => txt(p, "PartyLegalEntity", "RegistrationName") || txt(p, "PartyName", "Name");
  const country = (p: El | undefined) => txt(p, "PostalAddress", "Country", "IdentificationCode").toUpperCase();
  const vat = (p: El | undefined) => kids(p, "PartyTaxScheme").map((x) => txt(x, "CompanyID")).find(Boolean) ?? "";
  if (!seller) err("BG-4", "Липсва продавачът.");
  if (!buyer) err("BG-7", "Липсва купувачът.");
  if (seller && !name(seller)) err("BT-27", "Липсва името на продавача.");
  if (buyer && !name(buyer)) err("BT-44", "Липсва името на купувача.");
  if (seller && !country(seller)) err("BT-40", "Липсва държавата в адреса на продавача.");
  if (buyer && !country(buyer)) err("BT-55", "Липсва държавата в адреса на купувача.");
  for (const [p, who, bt] of [[seller, "продавача", "BT-34"], [buyer, "купувача", "BT-49"]] as const) {
    if (!p) continue;
    const ep = kid(p, "EndpointID");
    if (!ep?.text.trim()) err(bt, `Липсва електронният адрес на ${who} (EndpointID). Без него фактурата не може да се изпрати през Peppol. Попълнете ДДС номер или имейл.`);
    else if (!ep.attrs.schemeID) err(bt, `Електронният адрес на ${who} няма схема (schemeID).`);
    else if (ep.attrs.schemeID === "EM") warn(bt, `Електронният адрес на ${who} е имейл. Той става за изпращане по имейл, но не и през Peppol, където трябва код от регистъра (напр. 9926 за български ДДС номер).`);
  }
  const sVat = vat(seller), bVat = vat(buyer);
  for (const [v, who, bt] of [[sVat, "продавача", "BT-31"], [bVat, "купувача", "BT-48"]] as const) {
    if (v && !/^[A-Z]{2}[A-Z0-9+*.]{2,13}$/.test(v.replace(/\s/g, "").toUpperCase())) err(bt, `ДДС номерът на ${who} „${v}“ трябва да започва с код на държавата (напр. BG123456789).`);
    else if (v.toUpperCase().startsWith("BG") && !/^BG\d{9,10}$/.test(v.replace(/\s/g, "").toUpperCase())) err(bt, `Българският ДДС номер на ${who} „${v}“ трябва да е BG и 9 или 10 цифри.`);
  }
  if (seller && !sVat && !txt(seller, "PartyLegalEntity", "CompanyID") && !txt(seller, "PartyIdentification", "ID"))
    err("BT-30", "Липсва ДДС номер, ЕИК или друг идентификатор на продавача (BR-CO-26).");
  // български изисквания към издадените от българска фирма документи
  if (country(seller) === "BG") {
    if (id && !/^\d{10}$/.test(id)) err("BT-1", `Номерът „${id}“ трябва да е точно 10 цифри (чл. 78 ППЗДДС).`);
    if (["381", "383"].includes(type) || credit) {
      if (!txt(doc, "BillingReference", "InvoiceDocumentReference", "ID")) err("BT-25", "Известието трябва да посочва номера и датата на фактурата, към която е издадено (чл. 115 ЗДДС).");
    }
  }

  // Плащане
  for (const pm of kids(doc, "PaymentMeans")) {
    const code = txt(pm, "PaymentMeansCode");
    if (!code) err("BT-81", "Липсва код на начина на плащане.");
    const iban = txt(pm, "PayeeFinancialAccount", "ID");
    if (["58", "30"].includes(code) && !iban) err("BT-84", "При плащане по банков път трябва да има сметка (IBAN).");
    if (iban && /^[A-Z]{2}\d{2}/.test(iban.replace(/\s/g, "").toUpperCase()) && !ibanOk(iban)) err("BT-84", `IBAN ${iban} има грешна контролна сума.`);
  }

  // Редове
  const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
  const lines = kids(doc, lineTag);
  if (!lines.length) err("BG-25", "Фактурата няма нито един ред.");
  let sumLines = 0;
  const byCat = new Map<string, { net: number; line: number }>();
  const lineCats = new Set<string>();
  const ids = new Set<string>();
  lines.forEach((l, i) => {
    const n = i + 1;
    const lid = txt(l, "ID");
    if (!lid) err("BT-126", "Редът няма номер.", n);
    else if (ids.has(lid)) err("BT-126", `Номерът на реда ${lid} се повтаря.`, n);
    ids.add(lid);
    const q = kid(l, credit ? "CreditedQuantity" : "InvoicedQuantity");
    if (!q || Number.isNaN(num(q.text.trim()))) err("BT-129", "Липсва количество.", n);
    else if (!q.attrs.unitCode) err("BT-130", "Липсва мерна единица (unitCode).", n);
    const netTxt = txt(l, "LineExtensionAmount");
    if (Number.isNaN(num(netTxt))) err("BT-131", "Липсва нетна сума на реда.", n);
    else if (!/^-?\d+(\.\d{1,2})?$/.test(netTxt)) err("BT-131", `Сумата ${netTxt} има повече от 2 знака след десетичната точка.`, n);
    const net = c(netTxt) || 0;
    sumLines += net;
    if (!txt(l, "Item", "Name")) err("BT-153", "Редът няма наименование на стоката или услугата.", n);
    const price = txt(l, "Price", "PriceAmount");
    if (Number.isNaN(num(price))) err("BT-146", "Липсва единична цена.", n);
    else if (num(price) < 0) err("BT-146", "Единичната цена не може да е отрицателна (BR-27).", n);
    else if (q && !Number.isNaN(num(q.text.trim()))) {
      const base = num(txt(l, "Price", "BaseQuantity")) || 1;
      const allow = kids(l, "AllowanceCharge").reduce((s, a) => s + (txt(a, "ChargeIndicator") === "true" ? 1 : -1) * (c(txt(a, "Amount")) || 0), 0);
      const expect = Math.round((num(q.text.trim()) * num(price) * 100) / base) + allow;
      if (Math.abs(expect - net) > 1) warn("BT-131", `Количество × цена = ${fmt(expect)}, а сумата на реда е ${fmt(net)}.`, n);
    }
    const cat = kid(l, "Item", "ClassifiedTaxCategory");
    const cid = txt(cat, "ID");
    if (!cid) { err("BT-151", "Редът няма категория по ДДС.", n); return; }
    if (!CATS.includes(cid)) err("BT-151", `Непозната категория по ДДС „${cid}“.`, n);
    const rate = cid === "O" ? 0 : num(txt(cat, "Percent"));
    if (cid !== "O" && Number.isNaN(rate)) err("BT-152", "Липсва ставка на ДДС за реда.", n);
    if (cid === "O" && txt(cat, "Percent")) err("BT-152", "При „извън обхвата на ДДС“ (O) не се посочва ставка (BR-O-05).", n);
    if (cid === "S" && !(rate > 0)) err("BT-152", "При стандартна ставка (S) процентът трябва да е над 0 (BR-S-05).", n);
    if (["Z", "E", "AE", "K", "G"].includes(cid) && rate !== 0) err("BT-152", `При категория ${cid} ставката трябва да е 0.`, n);
    lineCats.add(cid);
    const k = `${cid}|${rate || 0}`;
    const g = byCat.get(k) ?? { net: 0, line: n };
    g.net += net; byCat.set(k, g);
  });

  // Общи суми
  const mt = kid(doc, "LegalMonetaryTotal");
  if (!mt) { err("BG-22", "Липсват общите суми (LegalMonetaryTotal)."); return out; }
  const lineExt = c(txt(mt, "LineExtensionAmount")), excl = c(txt(mt, "TaxExclusiveAmount")), incl = c(txt(mt, "TaxInclusiveAmount")), payable = c(txt(mt, "PayableAmount"));
  const prepaid = c(txt(mt, "PrepaidAmount")) || 0, rounding = c(txt(mt, "PayableRoundingAmount")) || 0;
  const docAllow = kids(doc, "AllowanceCharge").filter((a) => txt(a, "ChargeIndicator") === "false").reduce((s, a) => s + (c(txt(a, "Amount")) || 0), 0);
  const docCharge = kids(doc, "AllowanceCharge").filter((a) => txt(a, "ChargeIndicator") === "true").reduce((s, a) => s + (c(txt(a, "Amount")) || 0), 0);
  for (const [v, f] of [[lineExt, "BT-106"], [excl, "BT-109"], [incl, "BT-112"], [payable, "BT-115"]] as const)
    if (Number.isNaN(v)) err(f, "Липсва обща сума.");
  if (!Number.isNaN(lineExt) && lineExt !== sumLines) err("BT-106", `Сборът на редовете е ${fmt(sumLines)}, а общата сума е ${fmt(lineExt)} (BR-CO-10).`);
  if (!Number.isNaN(excl) && !Number.isNaN(lineExt) && excl !== lineExt - docAllow + docCharge) err("BT-109", `Сумата без ДДС ${fmt(excl)} не отговаря на редовете и отстъпките (BR-CO-13).`);

  // ДДС
  const totals = kids(doc, "TaxTotal");
  const withSub = totals.filter((t) => kids(t, "TaxSubtotal").length);
  if (!withSub.length) err("BG-23", "Липсва разбивката на ДДС по ставки (TaxSubtotal).");
  if (withSub.length > 1) err("BG-23", "Разбивката на ДДС трябва да е само веднъж (PEPPOL-EN16931-R053).");
  const main = withSub[0];
  const taxAmt = main ? c(txt(main, "TaxAmount")) : NaN;
  if (main && kid(main, "TaxAmount")?.attrs.currencyID && kid(main, "TaxAmount")!.attrs.currencyID.toUpperCase() !== ccy) err("BT-110", "ДДС с разбивката трябва да е във валутата на документа.");
  if (taxCcy && taxCcy !== ccy && !totals.some((t) => (kid(t, "TaxAmount")?.attrs.currencyID ?? "").toUpperCase() === taxCcy))
    err("BT-111", `Посочена е валута за ДДС ${taxCcy}, но липсва сумата на ДДС в нея (BR-53).`);
  if (main) {
    const subs = kids(main, "TaxSubtotal");
    let sumSub = 0;
    const seen = new Set<string>();
    for (const s of subs) {
      const cat = kid(s, "TaxCategory");
      const cid = txt(cat, "ID");
      const rate = cid === "O" ? 0 : num(txt(cat, "Percent")) || 0;
      const base = c(txt(s, "TaxableAmount")), tax = c(txt(s, "TaxAmount"));
      sumSub += tax || 0;
      const k = `${cid}|${rate}`;
      seen.add(k);
      const fromLines = byCat.get(k)?.net ?? 0;
      if (base !== fromLines - (subs.length === 1 ? docAllow - docCharge : 0) && !(docAllow || docCharge))
        err("BT-116", `Основата за ${cid} ${rate}% е ${fmt(base)}, а сборът на редовете с тази ставка е ${fmt(fromLines)}.`);
      const expect = Math.round((base * rate) / 100);
      if (Math.abs(expect - tax) > 100) err("BT-117", `ДДС за ${cid} ${rate}% е ${fmt(tax)}, а ${fmt(base)} × ${rate}% = ${fmt(expect)} (BR-CO-17).`);
      else if (Math.abs(expect - tax) > 1) warn("BT-117", `ДДС за ${cid} ${rate}% е ${fmt(tax)}, а ${fmt(base)} × ${rate}% = ${fmt(expect)}. Разликата е от закръгляне по редове.`);
      if (EXEMPT.includes(cid) && !txt(cat, "TaxExemptionReason") && !txt(cat, "TaxExemptionReasonCode"))
        err("BT-120", `При категория ${cid} трябва да има основание за освобождаване (напр. член от ЗДДС).`);
      if (cid !== "S" && cid !== "O" && tax !== 0) err("BT-117", `При категория ${cid} ДДС трябва да е 0.`);
    }
    for (const k of byCat.keys()) if (!seen.has(k)) err("BG-23", `Има редове с ${k.replace("|", " ")}%, но липсва ред за тях в разбивката на ДДС.`);
    if (!Number.isNaN(taxAmt) && taxAmt !== sumSub) err("BT-110", `Общото ДДС ${fmt(taxAmt)} не е равно на сбора по ставки ${fmt(sumSub)} (BR-CO-14).`);
  }
  if (!Number.isNaN(incl) && !Number.isNaN(excl) && !Number.isNaN(taxAmt) && incl !== excl + taxAmt) err("BT-112", `Сумата с ДДС ${fmt(incl)} не е равна на ${fmt(excl)} + ${fmt(taxAmt)} (BR-CO-15).`);
  if (!Number.isNaN(payable) && !Number.isNaN(incl) && payable !== incl - prepaid + rounding) err("BT-115", `Сумата за плащане ${fmt(payable)} не отговаря на сумата с ДДС и авансите (BR-CO-16).`);

  // Правила по категории
  const has = (x: string) => lineCats.has(x);
  if ([...lineCats].some((x) => x !== "O") && !sVat) err("BT-31", "Продавачът трябва да има ДДС номер, щом фактурата съдържа ДДС категория, различна от „извън обхвата“ (BR-S-02, BR-Z-02, BR-E-02 и др.).");
  if ((has("AE") || has("K")) && !bVat) err("BT-48", "При обратно начисляване или вътреобщностна доставка купувачът трябва да има ДДС номер (BR-AE-02, BR-IC-02).");
  if (has("K")) {
    if (!txt(doc, "Delivery", "ActualDeliveryDate") && !kid(doc, "InvoicePeriod")) err("BT-72", "При вътреобщностна доставка трябва да има дата на доставка или период (BR-IC-11).");
    if (!txt(doc, "Delivery", "DeliveryLocation", "Address", "Country", "IdentificationCode")) err("BT-80", "При вътреобщностна доставка трябва да има държава на доставка (BR-IC-12).");
  }
  if (has("O")) {
    if (lineCats.size > 1) err("BT-151", "Фактура с „извън обхвата на ДДС“ (O) не може да съдържа други категории (BR-O-11).");
    if (sVat || bVat) err("BT-31", "При „извън обхвата на ДДС“ (O) не се посочват ДДС номера (BR-O-02).");
  }
  return out;
}
