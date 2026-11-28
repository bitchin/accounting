// Файлове за масово плащане на заплати: CSV и SEPA (pain.001.001.03)

export type Transfer = { name: string; iban: string; amount: number; reason: string };

// BIC по банковия код в българския IBAN (символи 5–8)
const BG_BIC: Record<string, string> = {
  UNCR: "UNCRBGSF", BPBI: "BPBIBGSF", STSA: "STSABGSF", FINV: "FINVBGSF", UBBS: "UBBSBGSF", RZBB: "RZBBBGSF", CECB: "CECBBGSF",
  IORT: "IORTBGSF", BUIN: "BUINBGSF", PRCB: "PRCBBGSF", TTBB: "TTBBBG22", BNPA: "BNPABGSX", CREX: "CREXBGSF", IABG: "IABGBGSF",
  TBIB: "TBIBBGSF", DEMI: "DEMIBGSF", BGUS: "BGUSBGSF", NASB: "NASBBGSF", INTF: "INTFBGSF", CITI: "CITIBGSX", BINV: "BINVBGSF",
  ICBK: "ICBKBGSF", TCZB: "TCZBBGSF", KORP: "KORPBGSF", INGB: "INGBBGSF", BNBG: "BNBGBGSD", RZBA: "RZBABGSF",
};
export const bicFor = (iban: string) => (iban.replace(/\s/g, "").toUpperCase().startsWith("BG") ? BG_BIC[iban.replace(/\s/g, "").toUpperCase().slice(4, 8)] : undefined);

const clean = (s: string) => s.replace(/\s/g, "").toUpperCase();
const eur = (c: number) => (c / 100).toFixed(2);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// SEPA позволява латиница; кирилицата се транслитерира по Закона за транслитерацията
const TR: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
export function latin(s: string) {
  return s.split("").map((ch) => {
    const lo = ch.toLowerCase(), t = TR[lo];
    if (t === undefined) return ch;
    return ch === lo ? t : t.charAt(0).toUpperCase() + t.slice(1);
  }).join("").replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, " ").slice(0, 140);
}

export function salaryCsv(list: Transfer[]) {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  return "﻿" + ["Получател;IBAN;BIC;Сума;Основание", ...list.map((t) => [q(t.name), clean(t.iban), bicFor(t.iban) ?? "", eur(t.amount).replace(".", ","), q(t.reason)].join(";"))].join("\r\n");
}

export function salaryPain001(opts: { msgId: string; date: string; debtorName: string; debtorIban: string; list: Transfer[]; purpose?: string; bic?: string }) {
  const { msgId, date, debtorName, debtorIban, list } = opts;
  const purpose = opts.purpose ?? "SALA"; // SALA заплати, TAXS данъци, SSBE осигуровки
  const total = list.reduce((s, t) => s + t.amount, 0);
  const dbic = bicFor(debtorIban);
  const tx = list.map((t, i) => {
    const bic = bicFor(t.iban) ?? opts.bic;
    return `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${esc(`${msgId}-${i + 1}`)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${eur(t.amount)}</InstdAmt></Amt>${bic ? `
        <CdtrAgt><FinInstnId><BIC>${bic}</BIC></FinInstnId></CdtrAgt>` : ""}
        <Cdtr><Nm>${esc(latin(t.name))}</Nm></Cdtr>
        <CdtrAcct><Id><IBAN>${clean(t.iban)}</IBAN></Id></CdtrAcct>
        <Purp><Cd>${purpose}</Cd></Purp>
        <RmtInf><Ustrd>${esc(latin(t.reason))}</Ustrd></RmtInf>
      </CdtTrfTxInf>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${esc(msgId)}</MsgId>
      <CreDtTm>${date}T09:00:00</CreDtTm>
      <NbOfTxs>${list.length}</NbOfTxs>
      <CtrlSum>${eur(total)}</CtrlSum>
      <InitgPty><Nm>${esc(latin(debtorName))}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${esc(msgId)}-1</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${list.length}</NbOfTxs>
      <CtrlSum>${eur(total)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><CtgyPurp><Cd>${purpose}</Cd></CtgyPurp></PmtTpInf>
      <ReqdExctnDt>${date}</ReqdExctnDt>
      <Dbtr><Nm>${esc(latin(debtorName))}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${clean(debtorIban)}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${dbic ? `<BIC>${dbic}</BIC>` : "<Othr><Id>NOTPROVIDED</Id></Othr>"}</FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
}
