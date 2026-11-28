// Тестове за проверката на IBAN (src/lib/validate.ts). Пускане: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkIban } from "../src/lib/validate.ts";

test("IBAN: български и чуждестранни се приемат", () => {
  for (const x of ["BG80BNBG96611020345678", "BG80 BNBG 9661 1020 3456 78", "LT121000011101001000", "DE89370400440532013000", "GB29NWBK60161331926819", "BE68539007547034", ""])
    assert.equal(checkIban(x), null, x);
});

test("IBAN: грешна дължина за държавата и грешни контролни цифри", () => {
  assert.match(checkIban("DE8937040044053201300"), /22 знака/);
  assert.match(checkIban("LT121000011101001001"), /контролните цифри/);
  assert.match(checkIban("12345"), /грешен формат/);
});
