// Run explicitly with npm run test:workflow; all mutations use a new temporary DATA_DIR.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const root = await mkdtemp(path.join(os.tmpdir(), "accounting-workflow-"));
const port = Number(process.env.WORKFLOW_TEST_PORT || 3419);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, DATA_DIR: root, AUTH_DISABLED: "1", BACKUP_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"],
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
  await page.goto(`${base}/invoices/new`, { waitUntil: "networkidle" });
  await page.locator("select[name=party_id]").selectOption({ label: "Кафе Лале ООД" });
  await page.locator("input[name=line_desc]").fill("Тестова услуга");
  await page.locator("input[name=line_price]").fill("100");
  const period = (await page.locator("input[name=date]").inputValue()).slice(0, 7);
  await page.getByRole("button", { name: "Издай фактурата" }).click();
  await page.waitForURL(/\/invoices\/\d+/, { timeout: 30000 });
  const invoiceUrl = page.url();
  let body = await page.locator("body").innerText();
  const number = body.match(/Фактура № (\d+)/)?.[1];
  assert.ok(number && body.includes("120,00") && body.includes("4532"));
  await Promise.all([page.waitForURL(/\/bank\/new\?invoice=/), page.getByRole("link", { name: "Получих плащане" }).click()]);
  await page.getByRole("button", { name: "Запиши плащането" }).click();
  await page.waitForURL(/\/bank(?:\?|$)/, { timeout: 30000 });
  await page.goto(invoiceUrl, { waitUntil: "networkidle" });
  body = await page.locator("body").innerText();
  assert.ok(body.includes("Платена") && body.includes("120,00"));
  await page.goto(`${base}/vat?p=${period}&tab=sales`, { waitUntil: "networkidle" });
  assert.ok((await page.locator("body").innerText()).includes(number));
  console.log("Успешно: фактура → счетоводен запис → плащане → ДДС дневник.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  if (server.exitCode === null) await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(5000)]);
  await rm(root, { recursive: true, force: true });
}
