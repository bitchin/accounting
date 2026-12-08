// Тестове за групирането на страниците от PDF с много фактури (src/lib/pdf-pages.ts). Пускане: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupPages, pagesLabel, pdfPageCount, pdfPages, makePool } from "../src/lib/pdf-pages.ts";
import { PDFDocument } from "pdf-lib";

const inv = (page, number, party = "111", extra = {}) => ({ page, ok: true, number, party, ...extra });

test("всяка страница е отделна фактура", () => {
  assert.deepEqual(groupPages([inv(1, "1"), inv(2, "2"), inv(3, "3")]), [[1], [2], [3]]);
});

test("продължение се събира с предишната страница", () => {
  assert.deepEqual(groupPages([inv(1, "1"), inv(2, "", "", { continuation: true }), inv(3, "3")]), [[1, 2], [3]]);
});

test("същият номер от същата фирма на съседна страница е една фактура (стр. 2 от 2, оригинал и копие)", () => {
  assert.deepEqual(groupPages([inv(1, "0000123"), inv(2, "0000 123"), inv(3, "0000123", "999")]), [[1, 2], [3]]);
});

test("страница без фактура прекъсва групата; редът не зависи от реда на прочитане", () => {
  assert.deepEqual(groupPages([inv(4, "", "", { continuation: true }), { page: 3, ok: false }, inv(2, "2"), inv(1, "1")]), [[1], [2], [4]]);
});

test("етикет на страниците", () => {
  assert.equal(pagesLabel([3]), "стр. 3");
  assert.equal(pagesLabel([3, 4, 5]), "стр. 3–5");
});

test("разделяне на PDF по страници", async () => {
  const d = await PDFDocument.create();
  for (let i = 0; i < 5; i++) d.addPage([200, 300 + i]);
  const bytes = (await d.save()).buffer;
  assert.equal(await pdfPageCount(bytes.slice(0)), 5);
  const part = await pdfPages(bytes.slice(0), [2, 3]);
  const back = await PDFDocument.load(await part.arrayBuffer());
  assert.equal(back.getPageCount(), 2);
  assert.equal(back.getPage(1).getHeight(), 302);
  assert.equal(await pdfPageCount(new TextEncoder().encode("не е pdf").buffer), 0);
});

test("опашката пуска най-много по 4 едновременно", async () => {
  const run = makePool(4);
  let now = 0, max = 0, done = 0;
  await new Promise((resolve) => {
    for (let i = 0; i < 10; i++) run(async () => { now++; max = Math.max(max, now); await new Promise((r) => setTimeout(r, 10)); now--; if (++done === 10) resolve(); });
  });
  assert.equal(max, 4);
});
