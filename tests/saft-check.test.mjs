// Тестове за проверката на SAF-T файла (src/lib/saft-check.ts). Пускане: npm test
// Файлът е сглобен тук на ръка, независимо от генератора в saft.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSaft, parseXml } from "../src/lib/saft-check.ts";

const A = (tag, v) => `<nsSAFT:${tag}><nsSAFT:Amount>${v}</nsSAFT:Amount></nsSAFT:${tag}>`;
const E = (tag, v) => `<nsSAFT:${tag}>${v}</nsSAFT:${tag}>`;
const acc = (id, open, close) => `<nsSAFT:Account>${E("AccountID", id)}${E("AccountDescription", "Сметка " + id)}${A("OpeningDebitBalance", open)}${A("ClosingDebitBalance", close)}</nsSAFT:Account>`;
const accCr = (id, open, close) => `<nsSAFT:Account>${E("AccountID", id)}${E("AccountDescription", "Сметка " + id)}${A("OpeningCreditBalance", open)}${A("ClosingCreditBalance", close)}</nsSAFT:Account>`;
const line = (a, side, v, extra = "") => `<nsSAFT:TransactionLine>${E("AccountID", a)}${extra}${A(side === "D" ? "DebitAmount" : "CreditAmount", v)}</nsSAFT:TransactionLine>`;

function build(o = {}) {
  const tx1 = o.tx1 ?? `<nsSAFT:Transaction>${E("TransactionID", 1)}${E("TransactionDate", "2026-11-10")}${line("411", "D", "120.00", E("CustomerID", 7))}${line("703", "C", "100.00")}${line("4532", "C", "20.00")}</nsSAFT:Transaction>`;
  const tx2 = `<nsSAFT:Transaction>${E("TransactionID", 2)}${E("TransactionDate", "2026-11-20")}${line("503", "D", "120.00")}${line("411", "C", "120.00", E("CustomerID", 7))}</nsSAFT:Transaction>`;
  const inv = `<nsSAFT:Invoice>${E("InvoiceNo", "0000000001")}<nsSAFT:CustomerInfo>${E("CustomerID", o.invCustomer ?? 7)}${E("Name", "Клиент ООД")}</nsSAFT:CustomerInfo>${E("InvoiceDate", "2026-11-10")}${E("TransactionID", 1)}
    <nsSAFT:InvoiceLine>${E("AccountID", "411")}${A("InvoiceLineAmount", o.line1 ?? "60.00")}${E("DebitCreditIndicator", "C")}<nsSAFT:TaxInformation>${E("TaxCode", 110020)}${A("TaxBase", "60.00")}${A("TaxAmount", "12.00")}</nsSAFT:TaxInformation></nsSAFT:InvoiceLine>
    <nsSAFT:InvoiceLine>${E("AccountID", "411")}${A("InvoiceLineAmount", "40.00")}${E("DebitCreditIndicator", "C")}<nsSAFT:TaxInformation>${E("TaxCode", 110020)}${A("TaxBase", "40.00")}${A("TaxAmount", "8.00")}</nsSAFT:TaxInformation></nsSAFT:InvoiceLine>
    <nsSAFT:DocumentTotals><nsSAFT:InvoiceDocumentTotals>${A("TaxBase", "100.00")}${A("TaxAmount", "20.00")}</nsSAFT:InvoiceDocumentTotals>${A("NetTotal", "100.00")}${A("GrossTotal", "120.00")}</nsSAFT:DocumentTotals></nsSAFT:Invoice>`;
  const pay = `<nsSAFT:Payment>${E("PaymentRefNo", 5)}${E("TransactionID", 2)}${E("TransactionDate", "2026-11-20")}<nsSAFT:PaymentLine>${E("AccountID", "411")}${E("CustomerID", 7)}${E("DebitCreditIndicator", "C")}${A("PaymentLineAmount", "120.00")}</nsSAFT:PaymentLine><nsSAFT:DocumentTotals>${A("GrossTotal", "120.00")}</nsSAFT:DocumentTotals></nsSAFT:Payment>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- тест -->
<nsSAFT:AuditFile xmlns:nsSAFT="mf:nra:dgti:dxxxx:declaration:v1">
  <nsSAFT:Header><nsSAFT:Company>${E("RegistrationNumber", "205123456")}${E("Name", "Слънчеви ябълки &amp; Ко ООД")}</nsSAFT:Company>${E("DefaultCurrencyCode", "EUR")}
    <nsSAFT:SelectionCriteria>${E("SelectionStartDate", "2026-11-01")}${E("SelectionEndDate", "2026-11-30")}</nsSAFT:SelectionCriteria></nsSAFT:Header>
  <nsSAFT:MasterFilesMonthly>
    <nsSAFT:GeneralLedgerAccounts>${acc("411", "0.00", "0.00")}${acc("503", "500.00", o.close503 ?? "620.00")}${accCr("703", "0.00", "100.00")}${accCr("4532", "0.00", "20.00")}${accCr("101", "500.00", "500.00")}</nsSAFT:GeneralLedgerAccounts>
    <nsSAFT:Customers><nsSAFT:Customer><nsSAFT:CompanyStructure>${E("Name", "Клиент ООД")}</nsSAFT:CompanyStructure>${E("CustomerID", 7)}${E("AccountID", "411")}</nsSAFT:Customer></nsSAFT:Customers>
    <nsSAFT:Suppliers></nsSAFT:Suppliers>
    <nsSAFT:TaxTable><nsSAFT:TaxTableEntry><nsSAFT:TaxCodeDetails>${E("TaxCode", 110020)}</nsSAFT:TaxCodeDetails></nsSAFT:TaxTableEntry></nsSAFT:TaxTable>
  </nsSAFT:MasterFilesMonthly>
  <nsSAFT:GeneralLedgerEntries>${E("NumberOfEntries", o.n ?? 2)}${E("TotalDebit", o.totalDr ?? "240.00")}${E("TotalCredit", "240.00")}
    <nsSAFT:Journal>${E("JournalID", "SALEPUR")}${tx1}</nsSAFT:Journal><nsSAFT:Journal>${E("JournalID", "BANK")}${tx2}</nsSAFT:Journal>
  </nsSAFT:GeneralLedgerEntries>
  <nsSAFT:SourceDocumentsMonthly>
    <nsSAFT:SalesInvoices>${E("NumberOfEntries", 1)}${E("TotalDebit", "0.00")}${E("TotalCredit", "100.00")}${inv}</nsSAFT:SalesInvoices>
    <nsSAFT:PurchaseInvoices>${E("NumberOfEntries", 0)}${E("TotalDebit", "0.00")}${E("TotalCredit", "0.00")}</nsSAFT:PurchaseInvoices>
    <nsSAFT:Payments>${E("NumberOfEntries", 1)}${E("TotalDebit", "0.00")}${E("TotalCredit", "120.00")}${pay}</nsSAFT:Payments>
  </nsSAFT:SourceDocumentsMonthly>
</nsSAFT:AuditFile>
`;
}

test("SAF-T: изправен файл, няма забележки", () => {
  assert.deepEqual(checkSaft(build()), []);
});

test("SAF-T: лошо оформен XML", () => {
  assert.match(checkSaft("<a><b>1</a>")[0].msg, /не е добре оформен/);
  assert.match(checkSaft(build().replace("&amp; Ко", "& Ко"))[0].msg, /&/);
  assert.match(checkSaft(build().replace("</nsSAFT:AuditFile>", ""))[0].msg, /не е затворен/);
  assert.equal(parseXml("<?xml?><a>x &lt; y</a>").text, "x < y");
});

test("SAF-T: запис с различни дебит и кредит", () => {
  const tx1 = `<nsSAFT:Transaction>${E("TransactionID", 1)}${E("TransactionDate", "2026-11-10")}${line("411", "D", "120.00", E("CustomerID", 7))}${line("703", "C", "100.00")}</nsSAFT:Transaction>`;
  const r = checkSaft(build({ tx1 }));
  assert.ok(r.some((i) => /запис 1: дебит 120,00 € не е равен на кредит 100,00 €/.test(i.msg)));
});

test("SAF-T: общите суми и броят в заглавието", () => {
  const r = checkSaft(build({ n: 3, totalDr: "239.99" }));
  assert.ok(r.some((i) => i.field === "GeneralLedgerEntries/NumberOfEntries"));
  assert.ok(r.some((i) => i.field === "TotalDebit"));
});

test("SAF-T: непознат клиент и сметка", () => {
  const tx1 = `<nsSAFT:Transaction>${E("TransactionID", 1)}${E("TransactionDate", "2026-11-10")}${line("411", "D", "120.00", E("CustomerID", 8))}${line("704", "C", "100.00")}${line("4532", "C", "20.00")}</nsSAFT:Transaction>`;
  const r = checkSaft(build({ tx1, invCustomer: 9 }));
  assert.ok(r.some((i) => /клиент 8, който го няма/.test(i.msg)));
  assert.ok(r.some((i) => /сметка 704, която я няма/.test(i.msg)));
  assert.ok(r.some((i) => /фактура за продажба 0000000001 сочи клиент 9/.test(i.msg)));
});

test("SAF-T: салдото на сметка не се връзва", () => {
  const r = checkSaft(build({ close503: "600.00" }));
  assert.ok(r.some((i) => /сметка 503: начално салдо 500,00 € \+ оборот 120,00 € не дава крайното салдо 600,00 €/.test(i.msg)));
});

test("SAF-T: редовете на фактурата не дават общата сума", () => {
  const r = checkSaft(build({ line1: "61.00" }));
  assert.ok(r.some((i) => i.field === "NetTotal" && /101,00 €/.test(i.msg)));
});

test("SAF-T: сума без стотинки", () => {
  const r = checkSaft(build({ line1: "60" }));
  assert.ok(r.some((i) => /точка и две цифри/.test(i.msg)));
});
