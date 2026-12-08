import { test } from "node:test";
import assert from "node:assert/strict";
import { canon, matchLines } from "../src/lib/match-core.ts";

const inv = (id, kind, number, party, date, left) => ({ id, kind, number, party, date, left });
const L = (date, direction, amount, description, counterparty = "") => ({ date, direction, amount, description, counterparty });

test("кирилица и банкова латиница дават еднакви думи", () => {
  assert.equal(canon("ALEKS - ALEKSAND'R KhRISTOV SPASOV"), canon("Алекс - Александър Христов Спасов"));
  assert.equal(canon("AY DZhI EM DELIV'RI EOOD"), canon("АЙ ДЖИ ЕМ ДЕЛИВЪРИ ЕООД"));
  assert.equal(canon("KLIYN"), canon("КЛИИН"));
  assert.equal(canon("ShERI 61"), canon("ШЕРИ 61"));
});

test("едно плащане за няколко фактури на същата фирма", () => {
  const invs = [inv(1, "in", "0000727149", "ЕТ Алекс - Александър Христов", "2026-11-02", 57781), inv(2, "in", "0000727605", "ЕТ Алекс - Александър Христов", "2026-11-04", 80050),
    inv(3, "in", "0000728093", "ЕТ Алекс - Александър Христов", "2026-11-07", 1536), inv(4, "in", "1", "Опаковка БГ ЕООД", "2026-11-01", 1000)];
  const r = matchLines([L("2026-11-10", "out", 57781 + 1536, "ALEKS - ALEKSAND'R KhRISTOV SPASOV BG62STSA93000021669647, -593.17 EUR")], invs);
  assert.equal(r[0].kind, "invoice"); assert.equal(r[0].confidence, "high");
  assert.deepEqual(r[0].alloc.map((a) => a.id), [1, 3]);
});

test("фактура не се плаща два пъти; терминалът не се засича с фактури", () => {
  const invs = [inv(9, "out", "0000000051", "Би 2 Уай ООД", "2026-11-03", 2340), inv(10, "in", "5", "Морски дар 09 ЕООД", "2026-11-13", 26640)];
  const r = matchLines([
    L("2026-11-03", "in", 2340, "POKEME LTD - 007886 / Payment on TID 90506545, 23.40 EUR"),
    L("2026-11-03", "out", 34, "POKEME LTD - 007886 / Transaction fee, -0.34 EUR"),
    L("2026-11-18", "out", 26640, "MORSKI DAR 09 EOOD BG02STSA93000025301922, -266.40 EUR"),
    L("2026-11-19", "out", 26640, "MORSKI DAR 09 EOOD BG02STSA93000025301922, -266.40 EUR"),
  ], invs, new Set(["pokeme"]));
  assert.equal(r[0].kind, "pos"); assert.equal(r[0].account, "4981");
  assert.equal(r[1].kind, "pos"); assert.equal(r[1].account, "602");
  assert.equal(r[2].kind, "invoice"); assert.equal(r[2].confidence, "high");
  assert.equal(r[3].kind, "none");
});

test("частично плащане: най-старите първо", () => {
  const invs = [inv(1, "in", "11", "ТАКО ФУДС ООД", "2026-11-09", 12026), inv(2, "in", "12", "ТАКО ФУДС ООД", "2026-11-16", 30803)];
  const r = matchLines([L("2026-11-19", "out", 25280, "TAKO FUDS OOD BG90UNCR70001525021198, -252.80 EUR")], invs);
  assert.equal(r[0].confidence, "low");
  assert.deepEqual(r[0].alloc, [{ id: 1, amount: 12026 }, { id: 2, amount: 13254 }]);
});

test("превод от Glovo отива в 4982, а фактурата им с номер в основанието е удържана", () => {
  const invs = [inv(1, "in", "5000425388", "Глово България ЕООД", "2026-11-30", 12000), inv(2, "out", "60", "Глово България ЕООД", "2026-11-30", 44530)];
  const r = matchLines([L("2026-12-05", "in", 44530, "GLOVO BULGARIA EOOD / TILL 5000425388")], invs);
  assert.equal(r[0].kind, "pos"); assert.equal(r[0].account, "4982");
  assert.deepEqual(r[0].deduct, [{ id: 1, amount: 12000 }]);
  const r2 = matchLines([L("2026-12-05", "in", 1000, "BOLT OPERATIONS OU payout")], []);
  assert.equal(r2[0].kind, "pos"); assert.deepEqual(r2[0].deduct, []);
});

test("платформите се познават и на кирилица", async () => {
  const { platformOf } = await import("../src/lib/match-core.ts");
  assert.equal(platformOf("Глово България ЕООД"), "glovo");
  assert.equal(platformOf("WOLT BULGARIA EOOD"), "volt");
  assert.equal(platformOf("Волт Ентърпрайзис"), "volt");
  assert.equal(platformOf("Болт Оперейшънс"), "bolt");
  assert.equal(platformOf("Болтове и гайки ООД"), null);
});
