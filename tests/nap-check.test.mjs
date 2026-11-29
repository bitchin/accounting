// Тестове за проверката на файловете за НАП (src/lib/nap-check.ts). Пускане: npm test
// Записите са сглобени тук на ръка по ширините от nap-specs.md, независимо от генератора.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPayrollFiles, checkVatFiles, egnValid } from "../src/lib/nap-check.ts";

const T = (s, w) => String(s).padEnd(w, " ").slice(0, w);
const N = (s, w) => String(s).padStart(w, " ");
const A = (c) => (c ? `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}` : "").padStart(15, " ");
const ME = "BG205123456", PER = "202611";

/** Запис за дневника за продажбите. a: суми по код на колоната. */
function sale(seq, a, o = {}) {
  const c = (k) => a[k] ?? 0;
  const c10 = c("11") + c("12") + c("13") + c("14") + c("15") + c("16") + c("26"), c20 = c("21") + c("22") + c("23") + c("24");
  return [T(ME, 15), T(PER, 6), N("", 4), N(seq, 15), T(o.type ?? "01", 2), T(o.number ?? String(130 + seq).padStart(10, "0"), 20), T(o.date ?? "10/11/2026", 10),
    T(o.in ?? "BG131468980", 15), T(o.name ?? "Клиент ООД", 50), T("Стоки", 30),
    A(o.c10 ?? c10), A(c20), ...["11", "21", "12", "26", "22", "23", "13", "24", "14", "15", "16", "17", "18", "19", "25"].map((k) => A(c(k))), T("", 2)].join("");
}
function purchase(seq, base, vat) {
  return [T(ME, 15), T(PER, 6), N("", 4), N(seq, 15), T("01", 2), T(`F-${seq}`, 20), T("05/11/2026", 10), T("BG999999999", 15), T("Доставчик ЕООД", 50), T("Материали", 30),
    A(0), A(base), A(vat), A(0), A(0), A(0), A(0), T("", 2)].join("");
}
function deklar(s, p, o = {}) {
  const d = { ...s, ...o };
  const x = (k) => A(d[k] ?? 0);
  return [T(ME, 15), T("Слънчеви ябълки ООД", 50), T(PER, 6), T("Иван Петров", 50), N(d.n5, 15), N(d.n6, 15),
    ...["01-01", "01-20", "01-11", "01-21", "01-12", "01-22", "01-23", "01-13", "01-24", "01-14", "01-15", "01-16", "01-17", "01-18", "01-19",
      "01-30", "01-31", "01-41", "01-32", "01-42", "01-43"].map(x), N("", 4),
    ...["01-40", "01-50", "01-60", "01-70", "01-71", "01-80", "01-81", "01-82"].map(x)].join("");
}
const crlf = (rows) => rows.map((r) => r + "\r\n").join("");

function goodSet() {
  const sales = [sale(1, { "11": 100000, "21": 20000 }), sale(2, { "15": 50000 }, { in: "DE123456789", name: "Muster GmbH" })];
  const purch = [purchase(1, 40000, 8000)];
  const d = { n5: 2, n6: 1, "01-01": 150000, "01-20": 20000, "01-11": 100000, "01-21": 20000, "01-15": 50000, "01-31": 40000, "01-41": 8000, "01-40": 8000, "01-50": 12000, "01-71": 12000 };
  const vies = ["VHR11/2026" + N(1, 5), "VDR" + T("8507154438", 15) + T("Мария Иванова", 150) + T("София", 50) + T("1000", 4) + T("ул. Тест 1", 150) + "R",
    "VTR" + T(ME, 15) + T("Слънчеви ябълки ООД", 150) + T("ул. Тест 1", 200), "TTR" + N("500.00", 12) + N("500.00", 12),
    "VIR" + N(1, 5) + T("DE123456789", 15) + N("500.00", 12) + N("0.00", 12) + N("0.00", 12) + T("", 7)];
  return { deklar: crlf([deklar(d)]), prodagbi: crlf(sales), pokupki: crlf(purch), vies: crlf(vies), d, sales, purch };
}

test("ДДС: верни файлове, няма забележки", () => {
  const f = goodSet();
  assert.deepEqual(checkVatFiles(f, 2026, 11), []);
});

test("ДДС: грешна дължина на запис", () => {
  const f = goodSet();
  f.prodagbi = crlf([f.sales[0] + " ", f.sales[1]]);
  assert.ok(checkVatFiles(f, 2026, 11).some((i) => i.file === "PRODAGBI.TXT" && /425 знака/.test(i.msg)));
});

test("ДДС: невалиден месец в дата се отхвърля", () => {
  const f = goodSet();
  f.prodagbi = crlf([sale(1, { "11": 100000, "21": 20000 }, { date: "10/13/2026" }), f.sales[1]]);
  assert.ok(checkVatFiles(f, 2026, 11).some((i) => i.field === "02-06" && i.level === "error"));
});

test("ДДС: декларацията не съвпада с дневника", () => {
  const f = goodSet();
  f.deklar = crlf([deklar(f.d, null, { "01-21": 19999 })]);
  const r = checkVatFiles(f, 2026, 11);
  assert.ok(r.some((i) => i.field === "01-21" && i.level === "error"));
});

test("ДДС: сума с водещи нули и пропуск в номерацията", () => {
  const f = goodSet();
  const bad = f.sales[0].slice(0, 25) + N(3, 15) + f.sales[0].slice(40);
  const lead = bad.slice(0, 167) + "        0100.00" + bad.slice(182);
  f.prodagbi = crlf([lead, f.sales[1]]);
  const r = checkVatFiles(f, 2026, 11);
  assert.ok(r.some((i) => i.field === "02-03" && /трябва да е 1/.test(i.msg)));
  assert.ok(r.some((i) => i.field === "02-10" && /водещи нули/.test(i.msg)));
});

test("ДДС: ВОД без ДДС номер от ЕС и без VIES", () => {
  const f = goodSet();
  f.prodagbi = crlf([f.sales[0], sale(2, { "15": 50000 }, { in: "BG131468980", name: "Muster GmbH" })]);
  delete f.vies;
  const r = checkVatFiles(f, 2026, 11);
  assert.ok(r.some((i) => i.field === "02-07" && /ДДС номер от друга държава/.test(i.msg)));
  assert.ok(r.some((i) => i.file === "VIES.TXT" && /липсва VIES/.test(i.msg)));
});

test("ДДС: анулиран документ с празни суми е допустим", () => {
  const f = goodSet();
  const sales = [...f.sales, sale(3, {}, { number: "0000000133" })];
  f.prodagbi = crlf(sales);
  f.deklar = crlf([deklar({ ...f.d, n5: 3 })]);
  assert.deepEqual(checkVatFiles(f, 2026, 11), []);
});

test("ЕГН: контролна цифра и дата", () => {
  assert.equal(egnValid("8507154438"), true);
  assert.equal(egnValid("8507154432"), false);
  assert.equal(egnValid("8513324430"), false); // 13-и месец
});

// ---------- обр. 1 и обр. 6 ----------
const q = (s) => `"${s}"`;
function d1row(egn, base, tax) {
  const f = ["11", "2026", q("205123456"), q(egn), "0", q("ИВАНОВА"), q("МП"), "01", "1", "30", "0", "0", "0", "0", "0", "0", "0", "0",
    q("0020"), "20", "0", "0", "0", "0", "0", "160", "0", "2", q("1083"), "01", q("0000"),
    "0.00", "0.00", base, "10.92", "8.38", "4.80", "3.20", "0.40", "0.00", "0.00", "2.80", "2.20", "0.00", "0.00",
    base, "0.00", "1500.00", tax, "1200.00", "0", "0", q("205123456")];
  return f.join(",");
}
function d6(doo, upf, zo, tax) {
  const blank = Array(13).fill("");
  const b5 = ["11", "2026", "20/12/2026", "0", "5", doo, "", upf, "", zo, "", "", ""];
  const b8 = ["11", "2026", "20/12/2026", "0", "8", "", "", "", "", "", "", tax, ""];
  return [q("205123456"), q("СЛЪНЧЕВИ ЯБЪЛКИ ООД"), "", "", "", "", ...b5, ...b8, ...blank, ...blank, q("")].join(",") + "\r\n\x1a";
}

test("обр. 1/6: вноските се връзват", () => {
  const d1 = d1row("8507154438", "2000.00", "150.00") + "\r\n\x1a";
  // 2000 × (10.92 + 8.38 + 0.40)% = 394.00; УПФ 2000 × 5% = 100.00; ЗО 2000 × 8% = 160.00
  assert.deepEqual(checkPayrollFiles({ d1, d6: d6("394.00", "100.00", "160.00", "150.00") }, 2026, 11), []);
});

test("обр. 1/6: разлика във вноските и невалидно ЕГН", () => {
  const d1 = d1row("8507154432", "2000.00", "150.00") + "\r\n\x1a";
  const r = checkPayrollFiles({ d1, d6: d6("390.00", "100.00", "160.00", "150.00") }, 2026, 11);
  assert.ok(r.some((i) => i.file === "обр. 6" && /ДОО/.test(i.msg) && i.level === "error"));
  assert.ok(r.some((i) => i.field === "4" && /невалидно/.test(i.msg)));
});

test("обр. 1: малки букви и сума без стотинки", () => {
  const d1 = d1row("8507154438", "2000", "150.00").replace('"ИВАНОВА"', '"Иванова"') + "\r\n\x1a";
  const r = checkPayrollFiles({ d1 }, 2026, 11);
  assert.ok(r.some((i) => i.field === "6" && /главни букви/.test(i.msg)));
  assert.ok(r.some((i) => i.field === "34"));
});

test("обр. 1: задължителни полета по спецификацията (19, 28, 31, 53)", () => {
  const row = d1row("8507154438", "2000.00", "150.00").split(",");
  row[30] = q(""); row[52] = q(""); row[27] = q("2141");
  const r = checkPayrollFiles({ d1: row.join(",") + "\r\n\x1a" }, 2026, 11);
  const fields = r.filter((x) => x.level === "error").map((x) => x.field);
  assert.ok(fields.includes("31") && fields.includes("53") && fields.includes("28"));
});
