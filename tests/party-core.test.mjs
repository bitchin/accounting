import { test } from "node:test";
import assert from "node:assert/strict";
import { dupGroups, partyKey } from "../src/lib/party-core.ts";

test("едно и също име на кирилица и латиница", () => {
  assert.equal(partyKey("Гловоап ЕООД"), partyKey("GLOVOAPP EOOD"));
  assert.equal(partyKey("Wolt Bulgaria EOOD"), partyKey("Волт България ЕООД"));
  assert.notEqual(partyKey("Болт ООД"), partyKey("Волт ООД"));
});

test("групи: по ЕИК и по име, без да се сливат различни ЕИК", () => {
  const rows = [
    { id: 1, name: "Конвиниънс ЕООД", eik: "", vat_no: null, uses: 3 },
    { id: 2, name: "КОНВИНИЪНС ЕООД", eik: "204000111", vat_no: null, uses: 1 },
    { id: 3, name: "Convenience EOOD", eik: null, vat_no: "BG204000111", uses: 0 },
    { id: 4, name: "Алфа ООД", eik: "111111111", vat_no: null },
    { id: 5, name: "Алфа ООД", eik: "222222222", vat_no: null },
    { id: 6, name: "Бета", eik: null, vat_no: null },
  ];
  const g = dupGroups(rows);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map((r) => r.id), [2, 3, 1].sort((a, b) => (a === 2 ? -1 : b === 2 ? 1 : 0)));
  assert.equal(g[0][0].id, 2);
});
