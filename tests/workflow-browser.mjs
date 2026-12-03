// Run explicitly with npm run test:workflow; all mutations use a new temporary DATA_DIR.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const root = await mkdtemp(path.join(os.tmpdir(), "accounting-workflow-"));
const testDist = `.next-test-workflow-${process.pid}`;
const port = Number(process.env.WORKFLOW_TEST_PORT || 3419);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, DATA_DIR: root, AUTH_DISABLED: "1", BACKUP_DISABLED: "1", NEXT_TEST_DIST_DIR: testDist }, stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (d) => { logs += d; });
server.stderr.on("data", (d) => { logs += d; });
let browser;
try {
  for (let i = 0; i < 120 && !logs.includes("✓ Ready"); i++) {
    if (server.exitCode !== null) throw new Error(`Тестовият сървър спря: ${logs}`);
    await delay(250);
  }
  if (!logs.includes("✓ Ready")) throw new Error(`Тестовият сървър не стартира: ${logs}`);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(`${base}/settings/mail`, { waitUntil: "networkidle" });
  await page.locator('input[name="host"]').fill("mail.example.com");
  await page.locator('input[name="from"]').fill("sender@example.com");
  await page.locator('input[name="user"]').fill("sender@example.com");
  await page.locator('input[name="pass"]').fill("synthetic-password");
  await page.locator('select[name="secure"]').selectOption("plain");
  await page.getByRole("button", { name: "Запази настройките" }).click();
  await page.waitForURL(/\/settings\/mail\?saved=1/, { timeout: 30000 });
  const settingsFile = await readFile(path.join(root, "smtp.json"), "utf8");
  assert.ok(!settingsFile.includes("synthetic-password"));
  assert.equal(JSON.parse(settingsFile).ignoreTLS, true);
  await page.goto(`${base}/settings/mail`, { waitUntil: "networkidle" });
  assert.equal(await page.locator('input[name="pass"]').inputValue(), "");
  assert.equal(await page.locator('select[name="secure"]').inputValue(), "plain");
  console.log("Успешно: SMTP настройки с криптирана парола, без изпращане.");
  if (process.env.WORKFLOW_MAIL_ONLY !== "1") {
  await page.goto(`${base}/invoices/new`, { waitUntil: "networkidle" });
  assert.equal(await page.locator('input[name="line_rate"]').first().inputValue(), "20");
  await page.locator("select[name=party_id]").selectOption({ label: "Кафе Лале ООД" });
  await page.locator("input[name=line_desc]").fill("Тестова услуга");
  await page.locator("select[name=payment_method]").selectOption("cash");
  await page.getByLabel("Ед. цена с ДДС").fill("120");
  assert.equal(await page.locator("input[name=line_price]").inputValue(), "100.00");
  const period = (await page.locator("input[name=date]").inputValue()).slice(0, 7);
  await page.getByRole("button", { name: "Издай фактурата" }).click();
  await page.waitForURL(/\/invoices\/\d+/, { timeout: 30000 });
  const invoiceUrl = page.url();
  let body = await page.locator("body").innerText();
  const number = body.match(/Фактура № (\d+)/)?.[1];
  assert.ok(number && body.includes("120.00") && body.includes("4532"));
  assert.ok(body.includes("В брой"));
  const id = new URL(invoiceUrl).pathname.split("/").pop();
  await page.goto(`${base}/invoices/${id}/print`, { waitUntil: "networkidle" });
  assert.ok((await page.locator("body").innerText()).includes("Начин на плащане: В брой"));
  const xml = await page.request.get(`${base}/invoices/${id}/ubl`);
  assert.equal(xml.status(), 200);
  assert.ok((await xml.text()).includes("<cbc:PaymentMeansCode>10</cbc:PaymentMeansCode>"));
  await page.goto(`${base}/invoices/${id}/edit`, { waitUntil: "networkidle" });
  assert.equal(await page.locator("select[name=payment_method]").inputValue(), "cash");
  await page.goto(invoiceUrl, { waitUntil: "networkidle" });
  await Promise.all([page.waitForURL(/\/bank\/new\?invoice=/), page.getByRole("link", { name: "Получих плащане" }).click()]);
  await page.getByRole("button", { name: "Запиши плащането" }).click();
  await page.waitForURL(/\/bank(?:\?|$)/, { timeout: 30000 });
  await page.goto(invoiceUrl, { waitUntil: "networkidle" });
  body = await page.locator("body").innerText();
  assert.ok(body.includes("Платена") && body.includes("120.00"));
  await page.goto(`${base}/vat?p=${period}&tab=sales`, { waitUntil: "networkidle" });
  assert.ok((await page.locator("body").innerText()).includes(number));
  console.log("Успешно: фактура → счетоводен запис → плащане → ДДС дневник.");

  await page.goto(`${base}/payroll?p=${period}`, { waitUntil: "networkidle" });
  const approve = page.getByRole("button", { name: /Одобри заплатите за/ });
  await approve.click();
  await page.waitForURL(/\/payroll\?.*ok=1/, { timeout: 30000 });
  await page.getByText(/Заплатите за .* са одобрени и осчетоводени/).first().waitFor();
  await page.goto(`${base}/payroll/declarations?p=${period}`, { waitUntil: "networkidle" });
  assert.ok((await page.locator("body").innerText()).includes("Декларация 1"));
  console.log("Успешно: одобряване на ТРЗ → справка за декларации.");

  await page.goto(invoiceUrl, { waitUntil: "networkidle" });
  await page.getByLabel("Файл за прикачване").setInputFiles({ name: "test-attachment.txt", mimeType: "text/plain", buffer: Buffer.from("synthetic attachment") });
  await page.getByRole("button", { name: "Прикачи" }).click();
  await page.getByRole("link", { name: "test-attachment.txt" }).waitFor();
  const attachmentUrl = await page.getByRole("link", { name: "test-attachment.txt" }).getAttribute("href");
  assert.equal((await page.request.get(`${base}${attachmentUrl}`)).status(), 200);
  const downloaded = await page.request.get(`${base}/api/backup`);
  assert.equal(downloaded.status(), 200);
  const backup = await downloaded.body();
  assert.ok(backup.length > 1000);
  // Model loss of the separate file store: the database-only archive must not be mistaken for a full backup.
  const filesDir = path.join(root, "companies", "main", "files");
  const files = await readdir(filesDir);
  assert.equal(files.length, 1);
  await rm(path.join(filesDir, files[0]));
  await page.goto(`${base}/invoices/new`, { waitUntil: "networkidle" });
  await page.locator("select[name=party_id]").selectOption({ label: "Кафе Лале ООД" });
  await page.locator("input[name=line_desc]").fill("Създадена след архива");
  await page.locator("input[name=line_price]").fill("23");
  await page.getByRole("button", { name: "Издай фактурата" }).click();
  await page.waitForURL(/\/invoices\/\d+/, { timeout: 30000 });
  const laterUrl = page.url();
  const bad = await page.request.post(`${base}/api/backup/restore`, { multipart: { confirm: "on", file: { name: "invalid.tar.gz", mimeType: "application/gzip", buffer: Buffer.from("invalid") } }, maxRedirects: 0 });
  assert.match(bad.headers().location, /err=/);
  await page.goto(laterUrl, { waitUntil: "networkidle" });
  assert.ok((await page.locator("body").innerText()).includes("Създадена след архива"));
  const restored = await page.request.post(`${base}/api/backup/restore`, { multipart: { confirm: "on", file: { name: "backup.tar.gz", mimeType: "application/gzip", buffer: backup } }, maxRedirects: 0 });
  assert.match(restored.headers().location, /restored=1/);
  await page.goto(`${base}/invoices`, { waitUntil: "networkidle" });
  const restoredList = await page.locator("body").innerText();
  assert.ok(restoredList.includes("Тестова услуга"));
  assert.ok(!restoredList.includes("Създадена след архива"));
  await page.goto(`${base}/payroll?p=${period}`, { waitUntil: "networkidle" });
  await page.getByText(/Заплатите за .* са одобрени и осчетоводени/).first().waitFor();
  assert.equal((await page.request.get(`${base}${attachmentUrl}`)).status(), 404);
  console.log("Успешно: повреден архив се отхвърля; базата и одобрените заплати се възстановяват. Прикаченият файл не е в архива.");
  }
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  if (server.exitCode === null) await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(5000)]);
  await rm(path.join(process.cwd(), testDist), { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
}
