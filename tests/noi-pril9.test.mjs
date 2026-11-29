// Приложение № 9: XML трябва да е валиден спрямо официалната схема Pril9.xsd на НОИ (нужен е xmllint; иначе тестът се пропуска).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pril9Xml, splitName } from "../src/lib/noi-pril9-xml.ts";

let hasLint = true;
try { execFileSync("xmllint", ["--version"], { stdio: "ignore" }); } catch { hasLint = false; }

const base = { eik: "205123457", companyName: "ПРИМЕР ООД", tp: 10, region: "Кюстендил", subRegion: "Кюстендил", city: "Кюстендил", postcode: "2500", address: "ул. Примерна 1", phone: "", email: "",
  repName: "Иван Петров Георгиев", repPosition: "Управител", source: "205123457", now: new Date("2026-11-29T10:20:30") };
const doc = (o = {}) => ({ sheetNo: "A1B2C3D4E5F6", issuedOn: "2026-11-26", inboundNo: "17", inboundOn: "2026-11-27", from: "2026-11-26", to: "2026-12-04", egn: "8001015009", idType: 0, name: "Мария Иванова Петрова",
  months: [{ year: 2026, month: 11, fromDay: 26, toDay: 30, days: 3 }, { year: 2026, month: 12, fromDay: 1, toDay: 4, days: 4 }], dayHours: 8, seniorityMonths: 30, iban: "BG80BNBG96611020345678", ...o });

test("splitName", () => {
  assert.deepEqual(splitName("Мария Иванова Петрова"), { first: "Мария", sur: "Иванова", family: "Петрова" });
  assert.deepEqual(splitName("Иван Петров"), { first: "Иван", sur: "", family: "Петров" });
});

test("XML по Pril9.xsd е валиден (с и без IBAN, стаж под 6 месеца, ЛНЧ)", { skip: !hasLint }, () => {
  const dir = mkdtempSync(join(tmpdir(), "pril9-"));
  const xsd = new URL("./fixtures/Pril9.xsd", import.meta.url).pathname;
  for (const [i, d] of [[0, doc()], [1, doc({ iban: "", seniorityMonths: 2 })], [2, doc({ idType: 2, name: "Ян Ковач" })]]) {
    const f = join(dir, `p${i}.xml`);
    writeFileSync(f, pril9Xml({ ...base, docs: [d, doc({ sheetNo: "ZZ0000000001" })] }));
    execFileSync("xmllint", ["--noout", "--schema", xsd, f], { stdio: "pipe" });
  }
});
