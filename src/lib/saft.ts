// SAF-T за България (Стандартен одиторски файл за данъчни цели), месечен вариант.
// Структурата следва схемата на НАП (namespace mf:nra:dgti:dxxxx:declaration:v1, корен nsSAFT:AuditFile, версия 007).
// ВАЖНО: преди подаване файлът трябва да се провери срещу официалната XSD схема на НАП
// (BG_SAF-T_Schema_v_1.0.1.xsd или по-нова) и валидатора на портала. Тук са само задължителните и най-честите елементи.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { CHART } from "./accounts";

type Q = PGlite | Transaction;
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amt = (c: number) => (c / 100).toFixed(2);
const A = (tag: string, c: number) => `<nsSAFT:${tag}><nsSAFT:Amount>${amt(c)}</nsSAFT:Amount></nsSAFT:${tag}>`;
const E = (tag: string, v: unknown) => (v === null || v === undefined || v === "" ? "" : `<nsSAFT:${tag}>${esc(v)}</nsSAFT:${tag}>`);

// Тип сметка по SAF-T: Active / Passive / Bifunctional
const ACC_TYPE: Record<string, string> = { A: "Active", L: "Passive", E: "Passive", X: "Active", I: "Passive" };

const JOURNAL_TYPES: Record<string, [string, string]> = {
  invoice: ["SALEPUR", "Продажби и покупки"], payment: ["BANK", "Банка и каса"], payroll: ["PAYROLL", "Заплати"], depr: ["ASSETS", "Амортизации"],
  asset: ["ASSETS", "Дълготрайни активи"], vat_close: ["VAT", "ДДС"], yearclose: ["CLOSE", "Приключване"], opening: ["OPEN", "Начални салда"],
  civil: ["PAYROLL", "Граждански договори"], stock: ["STOCK", "Склад"], manual: ["GENERAL", "Мемориални ордери"], asset_out: ["ASSETS", "Дълготрайни активи"],
  allocate: ["CLOSE", "Приключване"], dividend: ["GENERAL", "Общ дневник"], exptax: ["GENERAL", "Общ дневник"], interest: ["GENERAL", "Общ дневник"], offset: ["GENERAL", "Общ дневник"],
};
const jType = (docType: string) => JOURNAL_TYPES[docType] ?? ["GENERAL", "Общ дневник"];

export type SaftOpts = { from: string; to: string; now?: string };

export async function buildSaft(pg: Q, { from, to, now }: SaftOpts) {
  const created = now ?? new Date().toISOString().slice(0, 10);
  const c = (await pg.query<{ name: string; eik: string; vat_no: string; vat_registered: boolean; address: string; manager: string; iban: string; bank: string; email: string; phone: string }>(
    "select name, eik, vat_no, vat_registered, address, manager, iban, bank, email, phone from settings where id=1")).rows[0] ?? { name: "", eik: "", vat_no: "", vat_registered: false, address: "", manager: "", iban: "", bank: "", email: "", phone: "" };
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);

  // ---- салда ----
  const bal = (await pg.query<{ account: string; open: number; dr: number; cr: number }>(`
    select l.account,
      coalesce(sum(case when j.date < $1 then l.debit-l.credit else 0 end),0)::bigint open,
      coalesce(sum(case when j.date between $1 and $2 then l.debit else 0 end),0)::bigint dr,
      coalesce(sum(case when j.date between $1 and $2 then l.credit else 0 end),0)::bigint cr
    from journal j join journal_lines l on l.entry_id=j.id where j.date <= $2 group by l.account`, [from, to])).rows;
  const balMap = new Map(bal.map((b) => [b.account, { open: Number(b.open), dr: Number(b.dr), cr: Number(b.cr) }]));
  const accRows = CHART.filter(([code]) => balMap.has(code)).map(([code, name, t]) => {
    const b = balMap.get(code)!;
    const close = b.open + b.dr - b.cr;
    return `      <nsSAFT:Account>
        ${E("AccountID", code)}${E("AccountDescription", name)}${E("TaxpayerAccountID", code)}${E("AccountType", ACC_TYPE[t] ?? "Bifunctional")}${E("AccountCreationDate", "2000-01-01")}
        ${b.open >= 0 ? A("OpeningDebitBalance", b.open) : A("OpeningCreditBalance", -b.open)}
        ${close >= 0 ? A("ClosingDebitBalance", close) : A("ClosingCreditBalance", -close)}
      </nsSAFT:Account>`;
  });

  // ---- контрагенти ----
  const parties = (await pg.query<{ id: number; name: string; eik: string | null; vat_no: string | null; country: string | null; sold: boolean; bought: boolean }>(`
    select p.id, p.name, p.eik, p.vat_no, p.country,
      exists(select 1 from invoices i where i.party_id=p.id and i.kind='out') sold, exists(select 1 from invoices i where i.party_id=p.id and i.kind='in') bought
    from parties p order by p.id`)).rows;
  const partyBal = async (acc: string, pid: number) => {
    const r = (await pg.query<{ o: number; cl: number }>(`
      select coalesce(sum(case when i.date < $3 then (case when i.kind='out' then i.net+i.vat else -(i.net+i.vat) end) else 0 end),0)::bigint
           - coalesce((select sum(case when pm.direction='in' then pm.amount else -pm.amount end) from payments pm join invoices x on x.id=pm.invoice_id where x.party_id=$1 and x.kind=$2 and pm.date < $3),0)::bigint o,
           coalesce(sum(case when i.date <= $4 then (case when i.kind='out' then i.net+i.vat else -(i.net+i.vat) end) else 0 end),0)::bigint
           - coalesce((select sum(case when pm.direction='in' then pm.amount else -pm.amount end) from payments pm join invoices x on x.id=pm.invoice_id where x.party_id=$1 and x.kind=$2 and pm.date <= $4),0)::bigint cl
      from invoices i where i.party_id=$1 and i.kind=$2 and i.annulled_at is null`, [pid, acc === "411" ? "out" : "in", from, to])).rows[0];
    return { o: Number(r.o), cl: Number(r.cl) };
  };
  const partyXml = async (p: (typeof parties)[number], tag: "Customer" | "Supplier") => {
    const acc = tag === "Customer" ? "411" : "401";
    const b = await partyBal(acc, p.id);
    const country = !p.country || p.country === "EU" ? (p.vat_no?.slice(0, 2).toUpperCase() || "BG") : p.country;
    return `      <nsSAFT:${tag}>
        <nsSAFT:CompanyStructure>${E("RegistrationNumber", p.eik || p.vat_no || "999999999999999")}${E("Name", p.name)}<nsSAFT:Address>${E("City", "-")}${E("Country", country)}</nsSAFT:Address>${p.vat_no ? `<nsSAFT:TaxRegistration>${E("TaxRegistrationNumber", p.vat_no)}${E("TaxType", "100010")}${E("TaxNumber", p.vat_no)}</nsSAFT:TaxRegistration>` : ""}</nsSAFT:CompanyStructure>
        ${E(`${tag}ID`, p.id)}${E("AccountID", acc)}
        ${tag === "Customer" ? (b.o >= 0 ? A("OpeningDebitBalance", b.o) : A("OpeningCreditBalance", -b.o)) : (b.o <= 0 ? A("OpeningCreditBalance", -b.o) : A("OpeningDebitBalance", b.o))}
        ${tag === "Customer" ? (b.cl >= 0 ? A("ClosingDebitBalance", b.cl) : A("ClosingCreditBalance", -b.cl)) : (b.cl <= 0 ? A("ClosingCreditBalance", -b.cl) : A("ClosingDebitBalance", b.cl))}
      </nsSAFT:${tag}>`;
  };
  const customers: string[] = [], suppliers: string[] = [];
  for (const p of parties) { if (p.sold) customers.push(await partyXml(p, "Customer")); if (p.bought) suppliers.push(await partyXml(p, "Supplier")); }

  // ---- дневник ----
  const entries = (await pg.query<{ id: number; date: string; doc_type: string; doc_id: number | null; description: string; doc_no: string | null; party_id: number | null }>(
    "select id, date::text, doc_type, doc_id, description, doc_no, party_id from journal where date between $1 and $2 order by date, id", [from, to])).rows;
  const lines = (await pg.query<{ id: number; entry_id: number; account: string; debit: number; credit: number }>(
    "select l.id, l.entry_id, l.account, l.debit, l.credit from journal_lines l join journal j on j.id=l.entry_id where j.date between $1 and $2 order by l.id", [from, to])).rows;
  const byEntry = new Map<number, typeof lines>();
  for (const l of lines) { if (!byEntry.has(l.entry_id)) byEntry.set(l.entry_id, []); byEntry.get(l.entry_id)!.push(l); }
  const invParty = new Map((await pg.query<{ id: number; party_id: number; kind: string }>("select id, party_id, kind from invoices where date between $1 and $2", [from, to])).rows.map((r) => [r.id, r]));
  const journals = new Map<string, string[]>();
  let totalDr = 0, totalCr = 0;
  for (const e of entries) {
    const [jt] = jType(e.doc_type);
    const inv = e.doc_type === "invoice" && e.doc_id ? invParty.get(e.doc_id) : undefined;
    const pid = e.party_id ?? inv?.party_id;
    const tl = (byEntry.get(e.id) ?? []).map((l) => {
      // червено сторно (отрицателна сума): в SAF-T сумите са положителни, затова минус по дебит става кредит и обратно
      const dr = l.debit < 0 || l.credit < 0 ? Math.max(l.debit, 0) + Math.max(-l.credit, 0) : l.debit;
      const cr = l.debit < 0 || l.credit < 0 ? Math.max(l.credit, 0) + Math.max(-l.debit, 0) : l.credit;
      totalDr += dr; totalCr += cr;
      return `          <nsSAFT:TransactionLine>${E("RecordID", l.id)}${E("AccountID", l.account)}${E("TaxpayerAccountID", l.account)}${pid ? (inv?.kind === "in" || l.account === "401" ? E("SupplierID", pid) : E("CustomerID", pid)) : ""}${E("Description", e.description)}${dr ? A("DebitAmount", dr) : A("CreditAmount", cr)}</nsSAFT:TransactionLine>`;
    }).join("\n");
    const [y, m] = e.date.split("-").map(Number);
    const tx = `        <nsSAFT:Transaction>
          ${E("TransactionID", e.id)}${E("Period", m)}${E("PeriodYear", y)}${E("TransactionDate", e.date)}${E("SourceID", "system")}${E("TransactionType", "Normal")}${E("Description", e.description)}${E("BatchID", e.doc_no ?? e.doc_id ?? e.id)}${E("SystemEntryDate", e.date)}${E("GLPostingDate", e.date)}
${tl}
        </nsSAFT:Transaction>`;
    if (!journals.has(jt)) journals.set(jt, []);
    journals.get(jt)!.push(tx);
  }
  const journalXml = [...journals].map(([jt, txs]) => `      <nsSAFT:Journal>${E("JournalID", jt)}${E("Description", Object.values(JOURNAL_TYPES).find((x) => x[0] === jt)?.[1] ?? "Общ дневник")}${E("Type", jt)}
${txs.join("\n")}
      </nsSAFT:Journal>`).join("\n");

  // ---- първични документи ----
  const invs = (await pg.query<{ id: number; kind: "out" | "in"; number: string; party_id: number; party: string; eik: string | null; vat_no: string | null; date: string; doc_type: string; net: number; vat: number; rc_vat: number }>(`
    select i.id, i.kind, i.number, i.party_id, p.name party, p.eik, p.vat_no, i.date::text, i.doc_type, i.net, i.vat, i.rc_vat
    from invoices i join parties p on p.id=i.party_id where i.date between $1 and $2 and i.annulled_at is null order by i.date, i.id`, [from, to])).rows;
  const ilines = (await pg.query<{ invoice_id: number; pos: number; description: string; unit: string; qty: string; price: number; vat_rate: number; net: number; vat: number; category: string }>(
    "select l.invoice_id, l.pos, l.description, l.unit, l.qty::text, l.price, l.vat_rate, l.net, l.vat, l.category from invoice_lines l join invoices i on i.id=l.invoice_id where i.date between $1 and $2 and i.annulled_at is null order by l.invoice_id, l.pos, l.id", [from, to])).rows;
  const linesOf = new Map<number, typeof ilines>();
  for (const l of ilines) { if (!linesOf.has(l.invoice_id)) linesOf.set(l.invoice_id, []); linesOf.get(l.invoice_id)!.push(l); }
  const entryOf = new Map(entries.filter((e) => e.doc_type === "invoice").map((e) => [e.doc_id, e.id]));
  const invXml = (i: (typeof invs)[number]) => {
    const [y, m] = i.date.split("-").map(Number);
    const out = i.kind === "out";
    const ls = (linesOf.get(i.id) ?? []).map((l, k) => {
      // кредитно известие: сумите са отрицателни; при продажба основният ред е кредит (C), при покупка дебит (D)
      const neg = l.net < 0;
      const dc = out !== neg ? "C" : "D";
      const vatAmt = i.rc_vat && !l.vat ? Math.round((Math.abs(l.net) * l.vat_rate) / 100) : Math.abs(l.vat);
      return `          <nsSAFT:InvoiceLine>${E("LineNumber", k + 1)}${E("AccountID", out ? "411" : "401")}${E("ProductCode", l.category || "-")}${E("ProductDescription", l.description)}${E("Quantity", Number(l.qty))}${E("InvoiceUOM", l.unit)}${E("UOMToUOMBaseConversionFactor", 1)}${E("UnitPrice", amt(l.price))}${E("TaxPointDate", i.date)}${E("Description", l.description)}${A("InvoiceLineAmount", Math.abs(l.net))}${E("DebitCreditIndicator", dc)}<nsSAFT:TaxInformation>${E("TaxType", "100010")}${E("TaxCode", String(l.vat_rate ? 110000 + l.vat_rate : 110000))}${E("TaxPercentage", l.vat_rate)}${A("TaxBase", Math.abs(l.net))}${A("TaxAmount", vatAmt)}</nsSAFT:TaxInformation></nsSAFT:InvoiceLine>`;
    }).join("\n");
    const party = `<nsSAFT:${out ? "CustomerInfo" : "SupplierInfo"}>${E(out ? "CustomerID" : "SupplierID", i.party_id)}${E("Name", i.party)}<nsSAFT:BillingAddress>${E("City", "-")}${E("Country", i.vat_no?.slice(0, 2).toUpperCase().match(/^[A-Z]{2}$/) ? i.vat_no.slice(0, 2).toUpperCase() : "BG")}</nsSAFT:BillingAddress></nsSAFT:${out ? "CustomerInfo" : "SupplierInfo"}>`;
    const typ = i.doc_type === "credit" ? "03" : i.doc_type === "debit" ? "02" : "01";
    return `        <nsSAFT:Invoice>
          ${E("InvoiceNo", i.number)}${party}${E("AccountID", out ? "411" : "401")}${E("Period", m)}${E("PeriodYear", y)}${E("InvoiceDate", i.date)}${E("InvoiceType", typ)}${E("SelfBillingIndicator", i.rc_vat ? "Y" : "N")}${E("SourceID", "system")}${E("GLPostingDate", i.date)}${E("TransactionID", entryOf.get(i.id) ?? "")}
${ls}
          <nsSAFT:DocumentTotals><nsSAFT:InvoiceDocumentTotals>${A("TaxBase", Math.abs(i.net))}${A("TaxAmount", Math.abs(i.vat || i.rc_vat))}</nsSAFT:InvoiceDocumentTotals>${A("NetTotal", Math.abs(i.net))}${A("GrossTotal", Math.abs(i.net + i.vat))}</nsSAFT:DocumentTotals>
        </nsSAFT:Invoice>`;
  };
  const sales = invs.filter((i) => i.kind === "out"), purch = invs.filter((i) => i.kind === "in");
  const sumSide = (list: typeof invs, side: "D" | "C", out: boolean) => list.reduce((s, i) => s + ((out ? i.net >= 0 : i.net < 0) === (side === "C") ? Math.abs(i.net) : 0), 0);

  const pays = (await pg.query<{ id: number; date: string; direction: "in" | "out"; amount: number; description: string; money_account: string; counter_account: string | null; invoice_id: number | null; party_id: number | null; kind: string | null }>(`
    select pm.id, pm.date::text, pm.direction, pm.amount, pm.description, pm.money_account, pm.counter_account, pm.invoice_id, i.party_id, i.kind
    from payments pm left join invoices i on i.id=pm.invoice_id where pm.date between $1 and $2 order by pm.date, pm.id`, [from, to])).rows;
  const payEntry = new Map(entries.filter((e) => e.doc_type === "payment").map((e) => [e.doc_id, e.id]));
  // Плащане на данъци и осигуровки от заплатите („46x“ е служебен знак): редовете са истинските сметки 46x от записа
  const payLines = (p: (typeof pays)[number], acc: string, who: string) => {
    const one = (n: number, a: string, dc: string, c: number, w = "") => `          <nsSAFT:PaymentLine>${E("LineNumber", n)}${E("AccountID", a)}${w}${E("Description", p.description)}${E("DebitCreditIndicator", dc)}${A("PaymentLineAmount", c)}</nsSAFT:PaymentLine>`;
    const ent = payEntry.get(p.id);
    const ls = acc === "46x" && ent ? (byEntry.get(ent) ?? []).filter((l) => l.account !== p.money_account) : [];
    if (ls.length) return ls.map((l, k) => one(k + 1, l.account, l.debit ? "D" : "C", l.debit || l.credit)).join("\n");
    return one(1, acc, p.direction === "in" ? "C" : "D", p.amount, who);
  };
  const payXml = pays.map((p) => {
    const [y, m] = p.date.split("-").map(Number);
    const acc = p.invoice_id ? (p.kind === "out" ? "411" : "401") : p.counter_account ?? "498";
    const who = p.party_id ? (p.kind === "out" ? E("CustomerID", p.party_id) : E("SupplierID", p.party_id)) : "";
    return `        <nsSAFT:Payment>
          ${E("PaymentRefNo", p.id)}${E("Period", m)}${E("PeriodYear", y)}${E("TransactionID", payEntry.get(p.id) ?? "")}${E("TransactionDate", p.date)}${E("PaymentMethod", p.money_account === "501" ? "01" : "03")}${E("Description", p.description)}${E("SourceID", "system")}${E("SystemEntryDate", p.date)}
${payLines(p, acc, who)}
          <nsSAFT:DocumentTotals>${A("GrossTotal", p.amount)}</nsSAFT:DocumentTotals>
        </nsSAFT:Payment>`;
  }).join("\n");

  const vatNo = c.vat_registered ? c.vat_no || `BG${c.eik}` : "";
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Проверете с официалната XSD схема на НАП преди подаване. -->
<nsSAFT:AuditFile xmlns:nsSAFT="mf:nra:dgti:dxxxx:declaration:v1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <nsSAFT:Header>
    ${E("AuditFileVersion", "007")}${E("AuditFileCountry", "BG")}${E("AuditFileRegion", "BG")}${E("AuditFileDateCreated", created)}${E("SoftwareCompanyName", "Accounting")}${E("SoftwareID", "accounting-bg")}${E("SoftwareVersion", "1.0")}
    <nsSAFT:Company>
      ${E("RegistrationNumber", c.eik)}${E("Name", c.name)}
      <nsSAFT:Address>${E("StreetName", c.address || "-")}${E("City", "-")}${E("Country", "BG")}${E("AddressType", "StreetAddress")}</nsSAFT:Address>
      <nsSAFT:Contact><nsSAFT:ContactPerson>${E("FirstName", c.manager || "-")}${E("LastName", "-")}</nsSAFT:ContactPerson>${E("Telephone", c.phone)}${E("Email", c.email)}</nsSAFT:Contact>${vatNo ? `
      <nsSAFT:TaxRegistration>${E("TaxRegistrationNumber", vatNo)}${E("TaxType", "100010")}${E("TaxNumber", vatNo)}</nsSAFT:TaxRegistration>` : ""}${c.iban ? `
      <nsSAFT:BankAccount>${E("IBANNumber", c.iban.replace(/\s/g, ""))}</nsSAFT:BankAccount>` : ""}
    </nsSAFT:Company>
    ${E("DefaultCurrencyCode", "EUR")}
    <nsSAFT:SelectionCriteria>${E("SelectionStartDate", from)}${E("SelectionEndDate", to)}${E("PeriodStart", fm)}${E("PeriodStartYear", fy)}${E("PeriodEnd", tm)}${E("PeriodEndYear", ty)}</nsSAFT:SelectionCriteria>
    ${E("HeaderComment", "M")}${E("TaxAccountingBasis", "A")}${E("TaxEntity", "Company")}
  </nsSAFT:Header>
  <nsSAFT:MasterFilesMonthly>
    <nsSAFT:GeneralLedgerAccounts>
${accRows.join("\n")}
    </nsSAFT:GeneralLedgerAccounts>
    <nsSAFT:Customers>
${customers.join("\n")}
    </nsSAFT:Customers>
    <nsSAFT:Suppliers>
${suppliers.join("\n")}
    </nsSAFT:Suppliers>
    <nsSAFT:TaxTable>
      <nsSAFT:TaxTableEntry>${E("TaxType", "100010")}${E("Description", "ДДС")}
${[[20, "Стандартна ставка 20%"], [9, "Намалена ставка 9%"], [0, "Нулева ставка / освободени"]].map(([r, d]) => `        <nsSAFT:TaxCodeDetails>${E("TaxCode", String(r ? 110000 + Number(r) : 110000))}${E("Description", d)}${E("TaxPercentage", r)}${E("Country", "BG")}</nsSAFT:TaxCodeDetails>`).join("\n")}
      </nsSAFT:TaxTableEntry>
    </nsSAFT:TaxTable>
  </nsSAFT:MasterFilesMonthly>
  <nsSAFT:GeneralLedgerEntries>
    ${E("NumberOfEntries", entries.length)}${E("TotalDebit", amt(totalDr))}${E("TotalCredit", amt(totalCr))}
${journalXml}
  </nsSAFT:GeneralLedgerEntries>
  <nsSAFT:SourceDocumentsMonthly>
    <nsSAFT:SalesInvoices>
      ${E("NumberOfEntries", sales.length)}${E("TotalDebit", amt(sumSide(sales, "D", true)))}${E("TotalCredit", amt(sumSide(sales, "C", true)))}
${sales.map(invXml).join("\n")}
    </nsSAFT:SalesInvoices>
    <nsSAFT:PurchaseInvoices>
      ${E("NumberOfEntries", purch.length)}${E("TotalDebit", amt(sumSide(purch, "C", false)))}${E("TotalCredit", amt(sumSide(purch, "D", false)))}
${purch.map(invXml).join("\n")}
    </nsSAFT:PurchaseInvoices>
    <nsSAFT:Payments>
      ${E("NumberOfEntries", pays.length)}${E("TotalDebit", amt(pays.filter((p) => p.direction === "out").reduce((s, p) => s + p.amount, 0)))}${E("TotalCredit", amt(pays.filter((p) => p.direction === "in").reduce((s, p) => s + p.amount, 0)))}
${payXml}
    </nsSAFT:Payments>
  </nsSAFT:SourceDocumentsMonthly>
</nsSAFT:AuditFile>
`;
  return { xml, stats: { accounts: accRows.length, customers: customers.length, suppliers: suppliers.length, entries: entries.length, sales: sales.length, purchases: purch.length, payments: pays.length, totalDr, totalCr } };
}
