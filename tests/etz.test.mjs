import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEtz } from "../src/lib/etz.ts";

const input = { eik: "205123456", egn: "8001015503", first: "Иван", middle: "", last: "Иванов", contractDate: "2026-10-31", contractType: "001", startDate: "2026-11-01", salary: 100000, nkpd: "12345678", kid: "1234", ekatte: "12345", hoursCode: "1", hours: 8, leave: 20 };

test("ЕТЗ изисква истинска дата на договора и точни кодове", () => {
  assert.throws(() => buildEtz({ ...input, contractDate: "" }));
  assert.throws(() => buildEtz({ ...input, contractDate: "2026-02-30" }));
  assert.throws(() => buildEtz({ ...input, contractType: "1" }));
  assert.throws(() => buildEtz({ ...input, nkpd: "1234" }));
});

test("ЕТЗ екранира имената и не извежда празни опционални полета", () => {
  const xml = buildEtz({ ...input, first: "Иван & Сие" });
  assert.match(xml, /<eik>205123456<\/eik>/);
  assert.match(xml, /<rowenum>\s*<employtype>01<\/employtype>/);
  assert.match(xml, /Иван &amp; Сие/);
  assert.doesNotMatch(xml, /<secondname>/);
  assert.match(xml, /<contractdate>2026-10-31<\/contractdate>/);
});
