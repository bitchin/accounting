// Тестове за електронните фактури (src/lib/ubl.ts, src/lib/einvoice-check.ts). Пускане: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ublXml, parseUbl } from "../src/lib/ubl.ts";
import { checkUbl } from "../src/lib/einvoice-check.ts";

const seller = { name: "Слънчеви Ябълки ООД", eik: "205123456", vatNo: "BG205123456", country: "BG", address: "ул. Овощна 12", city: "Кюстендил", postcode: "2500", email: "office@example.bg" };
const buyer = { name: "Клиент ЕООД", eik: "131468980", vatNo: "BG131468980", country: "BG", email: "buh@example.bg" };
const line = (description, qty, price, vat_rate = 20, vat_reason = null) => {
  const net = Math.round(qty * price);
  return { description, unit: "бр.", qty, price, vat_rate, vat_reason, net, vat: Math.round((net * vat_rate) / 100) };
};
const base = { number: "0000000123", date: "2026-11-20", due: "2026-12-04", docType: "invoice", seller, buyer, iban: "BG80BNBG96611020345678", bank: "Примерна банка", sellerVatRegistered: true };
const errors = (xml) => checkUbl(xml).filter((i) => i.level === "error");

test("е-фактура: редовна фактура с 20% и 9% минава проверката", () => {
  const xml = ublXml({ ...base, lines: [line("Ябълки", 10, 250), line("Нощувка", 2, 4500, 9)] });
  assert.deepEqual(errors(xml), []);
  const p = parseUbl(xml);
  assert.equal(p.number, "0000000123");
  assert.equal(p.net, 2500 + 9000);
  assert.equal(p.vat, 500 + 810);
  assert.equal(p.buyer.eik, "131468980");
  assert.equal(p.seller.city, "Кюстендил");
  assert.equal(p.lines[1].vat_rate, 9);
});

test("е-фактура: кредитно известие е с положителни суми и препратка", () => {
  const l = line("Връщане", 1, 1000); l.net = -1000; l.vat = -200;
  const xml = ublXml({ ...base, docType: "credit", number: "0000000124", ref: { number: "0000000123", date: "2026-11-20" }, lines: [l] });
  assert.match(xml, /<CreditNote /);
  assert.deepEqual(errors(xml), []);
  const p = parseUbl(xml);
  assert.equal(p.docType, "credit");
  assert.equal(p.total, 1200);
  assert.equal(p.ref, "0000000123");
});

test("е-фактура: известие без препратка и грешен номер се хващат", () => {
  const l = line("Връщане", 1, 1000); l.net = -1000; l.vat = -200;
  const xml = ublXml({ ...base, docType: "credit", number: "124", lines: [l] });
  const e = errors(xml).map((i) => i.field);
  assert.ok(e.includes("BT-25"));
  assert.ok(e.includes("BT-1"));
});

test("е-фактура: ВОД в ЕС иска ДДС номер на купувача и държава на доставка", () => {
  const de = { name: "Kunde GmbH", vatNo: "DE123456789", country: "DE" };
  const xml = ublXml({ ...base, buyer: de, lines: [line("Стока", 1, 10000, 0, "vod")] });
  assert.deepEqual(errors(xml), []);
  assert.match(xml, /<cbc:ID>K<\/cbc:ID>/);
  assert.match(xml, /DeliveryLocation/);
  const bad = ublXml({ ...base, buyer: { name: "Kunde", country: "DE" }, lines: [line("Стока", 1, 10000, 0, "vod")] });
  assert.ok(errors(bad).some((i) => i.field === "BT-48"));
});

test("е-фактура: нерегистрирана фирма е без ДДС номера (категория O)", () => {
  const xml = ublXml({ ...base, seller: { ...seller, vatNo: null }, sellerVatRegistered: false, lines: [line("Услуга", 1, 5000, 0, "nonreg")] });
  assert.deepEqual(errors(xml), []);
  assert.doesNotMatch(xml, /PartyTaxScheme/);
});

test("е-фактура: фактура във валута има ДДС и в евро", () => {
  const xml = ublXml({ ...base, currency: "USD", vatEur: 1710, lines: [line("Service", 1, 10000)] });
  assert.deepEqual(errors(xml), []);
  const p = parseUbl(xml);
  assert.equal(p.currency, "USD");
  assert.equal(p.vatEur, 1710);
});

test("е-фактура: развалени суми се откриват", () => {
  const xml = ublXml({ ...base, lines: [line("Ябълки", 10, 250)] }).replace('<cbc:PayableAmount currencyID="EUR">30.00', '<cbc:PayableAmount currencyID="EUR">31.00');
  assert.ok(errors(xml).some((i) => i.field === "BT-115"));
  const xml2 = ublXml({ ...base, lines: [line("Ябълки", 10, 250)] }).replace(/<cbc:EndpointID[^>]*>[^<]*<\/cbc:EndpointID>/g, "");
  assert.ok(errors(xml2).some((i) => i.field === "BT-34"));
  const xml3 = ublXml({ ...base, iban: "BG81BNBG96611020345678", lines: [line("Ябълки", 10, 250)] });
  assert.ok(errors(xml3).some((i) => i.field === "BT-84"));
});

test("е-фактура: чете CII (Factur-X / ZUGFeRD)", () => {
  const cii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument><ram:ID>RE-2026-77</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261115</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Beratung</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="HUR">3</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>AE</ram:CategoryCode><ram:RateApplicablePercent>0</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>300.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty><ram:Name>Berater GmbH</ram:Name><ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE987654321</ram:ID></ram:SpecifiedTaxRegistration></ram:SellerTradeParty>
      <ram:BuyerTradeParty><ram:Name>Слънчеви Ябълки ООД</ram:Name><ram:PostalTradeAddress><ram:CountryID>BG</ram:CountryID></ram:PostalTradeAddress><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">BG205123456</ram:ID></ram:SpecifiedTaxRegistration></ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20261215</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>300.00</ram:LineTotalAmount><ram:TaxBasisTotalAmount>300.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">0.00</ram:TaxTotalAmount><ram:GrandTotalAmount>300.00</ram:GrandTotalAmount><ram:DuePayableAmount>300.00</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
  const p = parseUbl(cii);
  assert.equal(p.format, "CII");
  assert.equal(p.number, "RE-2026-77");
  assert.equal(p.date, "2026-11-15");
  assert.equal(p.due, "2026-12-15");
  assert.equal(p.seller.vatNo, "DE987654321");
  assert.equal(p.buyer.vatNo, "BG205123456");
  assert.equal(p.lines[0].unit, "ч.");
  assert.equal(p.lines[0].price, 10000);
  assert.equal(p.lines[0].vat_cat, "AE");
  assert.equal(p.total, 30000);
});

test("е-фактура: намира XML, вграден в PDF (Factur-X)", async () => {
  const { xmlFromPdf } = await import("../src/lib/einvoice-read.ts");
  const { deflateSync } = await import("node:zlib");
  const xml = ublXml({ ...base, lines: [line("Ябълки", 10, 250)] });
  const data = deflateSync(Buffer.from(xml, "utf8"));
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n5 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length " + data.length + " >>\nstream\n", "latin1"),
    data, Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
  ]);
  const got = xmlFromPdf(new Uint8Array(pdf));
  assert.ok(got);
  assert.equal(parseUbl(got).number, "0000000123");
  assert.equal(xmlFromPdf(new Uint8Array(Buffer.from("%PDF-1.4\n%%EOF"))), null);
});
