import { test } from "node:test";
import assert from "node:assert/strict";
import { invoiceEmail } from "../src/lib/invoice-email.ts";

test("имейлът описва само действително приложените файлове и защитава HTML", () => {
  const xml = invoiceEmail('Фирма <тест>', '123', false);
  assert.match(xml.text, /XML/);
  assert.doesNotMatch(xml.text, /PDF/);
  assert.ok(xml.html.includes("Фирма &lt;тест&gt;"));
  assert.ok(!xml.html.includes("Фирма <тест>"));
  const pdf = invoiceEmail("Тест", "123", true);
  assert.match(pdf.text, /PDF/);
  assert.match(pdf.html, /PDF/);
});
