// Проверка на готовия SAF-T файл преди подаване. Чете XML наново и сверява вътрешната му логика:
// добре оформен XML, всеки запис с равни дебит и кредит, общите суми в заглавията, връзките към сметки,
// клиенти и доставчици, салдата на сметките и сумите по фактури и плащания.
// Не замества XSD схемата и валидатора на НАП, но хваща грешките, заради които файлът би бил върнат.
// Файлът няма външни зависимости, за да се тества направо с node (npm test).
import type { Issue } from "./nap-check";

export type Node = { name: string; kids: Node[]; text: string; line: number };

const FILE = "SAF-T";
const AMOUNT = /^-?\d+\.\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Малък XML четец: елементи, текст, коментари, декларация. Атрибутите се пропускат. Хвърля грешка при лошо оформен XML. */
export function parseXml(xml: string): Node {
  const root: Node = { name: "#root", kids: [], text: "", line: 1 };
  const stack: Node[] = [root];
  let i = 0, line = 1;
  const adv = (to: number) => { for (let k = i; k < to; k++) if (xml.charCodeAt(k) === 10) line++; i = to; };
  const decode = (s: string) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) =>
    e === "lt" ? "<" : e === "gt" ? ">" : e === "amp" ? "&" : e === "quot" ? '"' : e === "apos" ? "'" : String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const chunk = lt < 0 ? xml.slice(i) : xml.slice(i, lt);
    if (chunk.trim()) {
      if (stack.length === 1) throw new Error(`ред ${line}: текст извън основния елемент`);
      if (/&(?!(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(chunk)) throw new Error(`ред ${line}: знак „&“ без екраниране`);
      stack[stack.length - 1].text += decode(chunk);
    }
    if (lt < 0) { adv(xml.length); break; }
    adv(lt);
    if (xml.startsWith("<!--", i)) { const e = xml.indexOf("-->", i); if (e < 0) throw new Error(`ред ${line}: незатворен коментар`); adv(e + 3); continue; }
    if (xml.startsWith("<?", i)) { const e = xml.indexOf("?>", i); if (e < 0) throw new Error(`ред ${line}: незатворена декларация`); adv(e + 2); continue; }
    const gt = xml.indexOf(">", i);
    if (gt < 0) throw new Error(`ред ${line}: незатворен таг`);
    const tag = xml.slice(i + 1, gt);
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim();
      const top = stack.pop()!;
      if (top === root || top.name !== name) throw new Error(`ред ${line}: затварящ таг </${name}>, а се очаква </${top === root ? "—" : top.name}>`);
    } else {
      const self = tag.endsWith("/");
      const m = /^([A-Za-z_][\w.:-]*)(\s[^]*)?$/.exec(self ? tag.slice(0, -1) : tag);
      if (!m) throw new Error(`ред ${line}: невалиден таг <${tag.slice(0, 40)}>`);
      const n: Node = { name: m[1], kids: [], text: "", line };
      if (stack.length === 1 && root.kids.length) throw new Error(`ред ${line}: втори основен елемент`);
      stack[stack.length - 1].kids.push(n);
      if (!self) stack.push(n);
    }
    adv(gt + 1);
  }
  if (stack.length > 1) throw new Error(`елементът <${stack[stack.length - 1].name}> от ред ${stack[stack.length - 1].line} не е затворен`);
  if (!root.kids.length) throw new Error("файлът е празен");
  return root.kids[0];
}

const local = (n: Node) => n.name.replace(/^.*:/, "");
const kid = (n: Node | undefined, name: string) => n?.kids.find((k) => local(k) === name);
const kids = (n: Node | undefined, name: string) => n?.kids.filter((k) => local(k) === name) ?? [];
const txt = (n: Node | undefined, name: string) => kid(n, name)?.text.trim() ?? "";
const cents = (s: string) => { const neg = s.startsWith("-"); const [a, b = "0"] = s.replace("-", "").split("."); return (neg ? -1 : 1) * (Number(a) * 100 + Number(b.padEnd(2, "0").slice(0, 2))); };
const eur = (c: number) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, "0")} €`;

/** Проверява SAF-T файла. Връща списък със забележки; празен списък значи, че всичко е наред. */
export function checkSaft(xml: string): Issue[] {
  const out: Issue[] = [];
  const err = (msg: string, line?: number, field?: string) => out.push({ file: FILE, line, field, level: "error", msg });
  const warn = (msg: string, line?: number, field?: string) => out.push({ file: FILE, line, field, level: "warn", msg });

  let doc: Node;
  try { doc = parseXml(xml); } catch (e) { return [{ file: FILE, level: "error", msg: `XML не е добре оформен: ${(e as Error).message}` }]; }
  if (local(doc) !== "AuditFile") return [{ file: FILE, level: "error", msg: `основният елемент е <${doc.name}>, а трябва да е AuditFile` }];

  // Суми: формат навсякъде
  const amount = (n: Node | undefined, tag: string): number => {
    const a = kid(n, "Amount");
    if (!n) return 0;
    const s = a?.text.trim() ?? "";
    if (!AMOUNT.test(s)) { err(`сумата „${s}“ трябва да е с точка и две цифри след нея, напр. 120.00`, n.line, tag); return 0; }
    return cents(s);
  };
  const amt = (parent: Node | undefined, tag: string) => amount(kid(parent, tag), tag);

  // ---- заглавие ----
  const h = kid(doc, "Header");
  if (!h) err("липсва Header");
  const co = kid(h, "Company");
  if (!txt(co, "RegistrationNumber")) err("липсва ЕИК на фирмата", co?.line, "Company/RegistrationNumber");
  else if (!/^\d{9}(\d{4})?$/.test(txt(co, "RegistrationNumber"))) warn(`ЕИК „${txt(co, "RegistrationNumber")}“ не е от 9 или 13 цифри`, co?.line, "Company/RegistrationNumber");
  if (!txt(co, "Name")) err("липсва име на фирмата", co?.line, "Company/Name");
  const sel = kid(h, "SelectionCriteria");
  const from = txt(sel, "SelectionStartDate"), to = txt(sel, "SelectionEndDate");
  if (!DATE.test(from) || !DATE.test(to)) err("периодът (SelectionStartDate/EndDate) трябва да е с дати ГГГГ-ММ-ДД", sel?.line, "SelectionCriteria");
  else if (from > to) err(`началото на периода ${from} е след края му ${to}`, sel?.line, "SelectionCriteria");
  if (txt(h, "DefaultCurrencyCode") && !/^[A-Z]{3}$/.test(txt(h, "DefaultCurrencyCode"))) err("валутата трябва да е трибуквен код, напр. EUR", h?.line, "DefaultCurrencyCode");
  const inPeriod = (d: string) => !from || !to || (d >= from && d <= to);

  // ---- основни данни ----
  const mf = kid(doc, "MasterFilesMonthly") ?? kid(doc, "MasterFiles");
  if (!mf) err("липсва MasterFilesMonthly");
  const accounts = new Map<string, { open: number; close: number; line: number; moved: number }>();
  for (const a of kids(kid(mf, "GeneralLedgerAccounts"), "Account")) {
    const id = txt(a, "AccountID");
    if (!id) { err("сметка без номер", a.line, "AccountID"); continue; }
    if (accounts.has(id)) err(`сметка ${id} е описана два пъти`, a.line, "AccountID");
    if (!txt(a, "AccountDescription")) warn(`сметка ${id} е без име`, a.line, "AccountDescription");
    const open = amt(a, "OpeningDebitBalance") - amt(a, "OpeningCreditBalance");
    const close = amt(a, "ClosingDebitBalance") - amt(a, "ClosingCreditBalance");
    accounts.set(id, { open, close, line: a.line, moved: 0 });
  }
  const parties = (group: string, tag: string) => {
    const s = new Set<string>();
    for (const p of kids(kid(mf, group), tag)) {
      const id = txt(p, `${tag}ID`);
      if (!id) { err(`${tag === "Customer" ? "клиент" : "доставчик"} без номер`, p.line, `${tag}ID`); continue; }
      if (s.has(id)) err(`${tag === "Customer" ? "клиент" : "доставчик"} ${id} е описан два пъти`, p.line, `${tag}ID`);
      s.add(id);
      const name = txt(kid(p, "CompanyStructure"), "Name") || txt(p, "Name");
      if (!name) err(`${tag === "Customer" ? "клиент" : "доставчик"} ${id} е без име`, p.line);
      const acc = txt(p, "AccountID");
      if (acc && !accounts.has(acc)) warn(`${tag === "Customer" ? "клиент" : "доставчик"} ${id} сочи сметка ${acc}, която я няма в сметкоплана на файла`, p.line, "AccountID");
    }
    return s;
  };
  const customers = parties("Customers", "Customer"), suppliers = parties("Suppliers", "Supplier");
  const taxCodes = new Set(kids(kid(kid(mf, "TaxTable"), "TaxTableEntry"), "TaxCodeDetails").map((t) => txt(t, "TaxCode")));

  const refParty = (n: Node, what: string) => {
    const c = txt(n, "CustomerID"), s = txt(n, "SupplierID");
    if (c && !customers.has(c)) err(`${what} сочи клиент ${c}, който го няма в списъка с клиенти`, n.line, "CustomerID");
    if (s && !suppliers.has(s)) err(`${what} сочи доставчик ${s}, който го няма в списъка с доставчици`, n.line, "SupplierID");
  };

  // ---- главна книга ----
  const gl = kid(doc, "GeneralLedgerEntries");
  const txIds = new Set<string>();
  if (gl) {
    let n = 0, dr = 0, cr = 0;
    for (const j of kids(gl, "Journal")) for (const t of kids(j, "Transaction")) {
      n++;
      const id = txt(t, "TransactionID");
      const what = `запис ${id || "без номер"}`;
      if (!id) err("запис без номер", t.line, "TransactionID");
      else if (txIds.has(id)) err(`запис ${id} се повтаря`, t.line, "TransactionID");
      txIds.add(id);
      const d = txt(t, "TransactionDate");
      if (!DATE.test(d)) err(`${what}: датата „${d}“ трябва да е ГГГГ-ММ-ДД`, t.line, "TransactionDate");
      else if (!inPeriod(d)) err(`${what} е с дата ${d}, извън периода ${from} – ${to}`, t.line, "TransactionDate");
      const ls = kids(t, "TransactionLine");
      if (ls.length < 2) warn(`${what} има по-малко от два реда`, t.line);
      let tdr = 0, tcr = 0;
      for (const l of ls) {
        const acc = txt(l, "AccountID");
        const ld = kid(l, "DebitAmount") ? amt(l, "DebitAmount") : 0, lc = kid(l, "CreditAmount") ? amt(l, "CreditAmount") : 0;
        if (!kid(l, "DebitAmount") && !kid(l, "CreditAmount")) err(`${what}: ред без сума`, l.line);
        if (kid(l, "DebitAmount") && kid(l, "CreditAmount")) err(`${what}: ред с дебит и кредит едновременно`, l.line);
        if (!acc) err(`${what}: ред без сметка`, l.line, "AccountID");
        else if (!accounts.has(acc)) err(`${what} използва сметка ${acc}, която я няма в сметкоплана на файла`, l.line, "AccountID");
        else accounts.get(acc)!.moved += ld - lc;
        refParty(l, what);
        tdr += ld; tcr += lc;
      }
      if (tdr !== tcr) err(`${what}: дебит ${eur(tdr)} не е равен на кредит ${eur(tcr)}`, t.line);
      dr += tdr; cr += tcr;
    }
    const hn = txt(gl, "NumberOfEntries");
    if (hn !== String(n)) err(`в заглавието пише ${hn || "—"} записа, а във файла са ${n}`, gl.line, "GeneralLedgerEntries/NumberOfEntries");
    const td = txt(gl, "TotalDebit"), tc = txt(gl, "TotalCredit");
    if (!AMOUNT.test(td) || cents(td) !== dr) err(`общият дебит в заглавието е ${td || "—"}, а сборът на редовете е ${eur(dr)}`, gl.line, "TotalDebit");
    if (!AMOUNT.test(tc) || cents(tc) !== cr) err(`общият кредит в заглавието е ${tc || "—"}, а сборът на редовете е ${eur(cr)}`, gl.line, "TotalCredit");
    for (const [id, a] of accounts) if (a.open + a.moved !== a.close)
      err(`сметка ${id}: начално салдо ${eur(a.open)} + оборот ${eur(a.moved)} не дава крайното салдо ${eur(a.close)}`, a.line, "ClosingBalance");
  } else err("липсва GeneralLedgerEntries");

  // ---- първични документи ----
  const sd = kid(doc, "SourceDocumentsMonthly") ?? kid(doc, "SourceDocuments");
  const invoices = (group: string, label: string) => {
    const g = kid(sd, group);
    if (!g) return;
    const list = kids(g, "Invoice");
    let sumNet = 0;
    const seen = new Set<string>();
    for (const inv of list) {
      const no = txt(inv, "InvoiceNo");
      const what = `${label} ${no || "без номер"}`;
      if (!no) err(`${label} без номер`, inv.line, "InvoiceNo");
      else if (seen.has(no)) err(`${what} се повтаря`, inv.line, "InvoiceNo");
      seen.add(no);
      const d = txt(inv, "InvoiceDate");
      if (!DATE.test(d)) err(`${what}: датата „${d}“ трябва да е ГГГГ-ММ-ДД`, inv.line, "InvoiceDate");
      else if (!inPeriod(d)) err(`${what} е с дата ${d}, извън периода`, inv.line, "InvoiceDate");
      const info = kid(inv, group === "SalesInvoices" ? "CustomerInfo" : "SupplierInfo");
      if (!info) err(`${what}: липсват данни за ${group === "SalesInvoices" ? "клиента" : "доставчика"}`, inv.line);
      else refParty(info, what);
      const tx = txt(inv, "TransactionID");
      if (!tx) warn(`${what} не е свързана със счетоводен запис`, inv.line, "TransactionID");
      else if (gl && !txIds.has(tx)) err(`${what} сочи запис ${tx}, който го няма в главната книга`, inv.line, "TransactionID");
      const tot = kid(inv, "DocumentTotals");
      const net = amt(tot, "NetTotal"), gross = amt(tot, "GrossTotal");
      const it = kid(tot, "InvoiceDocumentTotals");
      const base = amt(it, "TaxBase"), vat = amt(it, "TaxAmount");
      // редовете: сумите с посоката си (D/C); сборът по абсолютна стойност трябва да е равен на NetTotal
      let lines = 0, lvat = 0, n = 0;
      const lsn = kids(inv, "InvoiceLine");
      const main = lsn.length ? txt(lsn[0], "DebitCreditIndicator") : "";
      for (const l of lsn) {
        n++;
        const dc = txt(l, "DebitCreditIndicator");
        if (dc !== "D" && dc !== "C") err(`${what}, ред ${n}: посоката трябва да е D или C`, l.line, "DebitCreditIndicator");
        const s = dc === main ? 1 : -1;
        lines += s * amt(l, "InvoiceLineAmount");
        const ti = kid(l, "TaxInformation");
        if (ti) {
          lvat += s * amt(ti, "TaxAmount");
          const code = txt(ti, "TaxCode");
          if (code && taxCodes.size && !taxCodes.has(code)) err(`${what}, ред ${n}: данъчен код ${code} го няма в таблицата с данъци`, ti.line, "TaxCode");
        }
        const acc = txt(l, "AccountID");
        if (acc && !accounts.has(acc)) warn(`${what}, ред ${n}: сметка ${acc} я няма в сметкоплана на файла`, l.line, "AccountID");
      }
      if (!lsn.length) err(`${what} е без редове`, inv.line);
      else if (Math.abs(lines) !== net) err(`${what}: сборът на редовете е ${eur(Math.abs(lines))}, а общо без ДДС е ${eur(net)}`, inv.line, "NetTotal");
      if (it && base !== net) err(`${what}: данъчната основа ${eur(base)} не е равна на сумата без ДДС ${eur(net)}`, inv.line, "TaxBase");
      if (lsn.length && Math.abs(Math.abs(lvat) - vat) > lsn.length) warn(`${what}: ДДС по редове е ${eur(Math.abs(lvat))}, а общо ${eur(vat)}`, inv.line, "TaxAmount");
      if (gross < net) err(`${what}: сумата с ДДС ${eur(gross)} е по-малка от сумата без ДДС ${eur(net)}`, inv.line, "GrossTotal");
      sumNet += net;
    }
    const hn = txt(g, "NumberOfEntries");
    if (hn !== String(list.length)) err(`${label}: в заглавието пише ${hn || "—"}, а документите са ${list.length}`, g.line, `${group}/NumberOfEntries`);
    const td = txt(g, "TotalDebit"), tc = txt(g, "TotalCredit");
    if (!AMOUNT.test(td) || !AMOUNT.test(tc)) err(`${label}: общите суми трябва да са с точка и две цифри`, g.line, `${group}/TotalDebit`);
    else if (cents(td) + cents(tc) !== sumNet) err(`${label}: общият дебит и кредит в заглавието (${eur(cents(td) + cents(tc))}) не отговарят на сбора на документите ${eur(sumNet)}`, g.line, `${group}/TotalDebit`);
  };
  invoices("SalesInvoices", "фактура за продажба");
  invoices("PurchaseInvoices", "фактура за покупка");

  const pg = kid(sd, "Payments");
  if (pg) {
    const list = kids(pg, "Payment");
    let pd = 0, pc = 0;
    for (const p of list) {
      const ref = txt(p, "PaymentRefNo");
      const what = `плащане ${ref || "без номер"}`;
      const d = txt(p, "TransactionDate");
      if (!DATE.test(d)) err(`${what}: датата „${d}“ трябва да е ГГГГ-ММ-ДД`, p.line, "TransactionDate");
      else if (!inPeriod(d)) err(`${what} е с дата ${d}, извън периода`, p.line, "TransactionDate");
      const tx = txt(p, "TransactionID");
      if (tx && gl && !txIds.has(tx)) err(`${what} сочи запис ${tx}, който го няма в главната книга`, p.line, "TransactionID");
      let sum = 0;
      for (const l of kids(p, "PaymentLine")) {
        const a = amt(l, "PaymentLineAmount");
        sum += a;
        const dc = txt(l, "DebitCreditIndicator");
        if (dc === "D") pd += a; else if (dc === "C") pc += a; else err(`${what}: посоката трябва да е D или C`, l.line, "DebitCreditIndicator");
        const acc = txt(l, "AccountID");
        if (acc && !accounts.has(acc)) warn(`${what}: сметка ${acc} я няма в сметкоплана на файла`, l.line, "AccountID");
        refParty(l, what);
      }
      if (!kids(p, "PaymentLine").length) err(`${what} е без редове`, p.line);
      const gross = amt(kid(p, "DocumentTotals"), "GrossTotal");
      if (sum !== gross) err(`${what}: сборът на редовете ${eur(sum)} не е равен на общата сума ${eur(gross)}`, p.line, "GrossTotal");
    }
    const hn = txt(pg, "NumberOfEntries");
    if (hn !== String(list.length)) err(`плащания: в заглавието пише ${hn || "—"}, а плащанията са ${list.length}`, pg.line, "Payments/NumberOfEntries");
    const td = txt(pg, "TotalDebit"), tc = txt(pg, "TotalCredit");
    if (!AMOUNT.test(td) || cents(td) !== pd) err(`плащания: общият дебит в заглавието е ${td || "—"}, а сборът е ${eur(pd)}`, pg.line, "Payments/TotalDebit");
    if (!AMOUNT.test(tc) || cents(tc) !== pc) err(`плащания: общият кредит в заглавието е ${tc || "—"}, а сборът е ${eur(pc)}`, pg.line, "Payments/TotalCredit");
  }
  return out;
}
