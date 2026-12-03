// Separate server, accounts and company databases; never uses the working DATA_DIR.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const root = await mkdtemp(path.join(os.tmpdir(), "accounting-access-"));
const testDist = `.next-test-access-${process.pid}`;
const secret = randomBytes(32).toString("hex"), port = Number(process.env.ACCESS_TEST_PORT || 3420);
const base = `http://127.0.0.1:${port}`, password = "test-password-123";
const user = (username, roles, admin = false) => {
  const salt = randomBytes(16).toString("hex");
  return { username, name: username, salt, hash: scryptSync(password, salt, 64).toString("hex"), v: 1, admin, roles, createdAt: new Date().toISOString() };
};
const users = [user("admin", {}, true), user("viewer", { main: "viewer" }), user("accountant", { main: "accountant", other: "viewer" })];
await writeFile(path.join(root, "users.json"), JSON.stringify(users));
await writeFile(path.join(root, "companies.json"), JSON.stringify([
  { id: "main", name: "Главна тестова фирма", eik: "205123456", demo: true, createdAt: "2026-01-01" },
  { id: "other", name: "Секретна тестова фирма", eik: "123456789", demo: false, createdAt: "2026-01-01" },
]));
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, DATA_DIR: root, AUTH_DISABLED: "0", AUTH_SECRET: secret, BACKUP_DISABLED: "1", NEXT_TEST_DIST_DIR: testDist }, stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (d) => { logs += d; });
server.stderr.on("data", (d) => { logs += d; });
let browser;
const session = (name) => {
  const body = Buffer.from(JSON.stringify({ u: name, v: 1, exp: Date.now() + 300_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
};
try {
  for (let i = 0; i < 120 && !logs.includes("✓ Ready"); i++) {
    if (server.exitCode !== null) throw new Error(`Тестовият сървър спря: ${logs}`);
    await delay(250);
  }
  if (!logs.includes("✓ Ready")) throw new Error(`Тестовият сървър не стартира: ${logs}`);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--no-sandbox"] });
  const anonymous = await browser.newContext();
  assert.equal((await anonymous.request.get(`${base}/api/backup`, { maxRedirects: 0 })).status(), 401);
  assert.equal((await anonymous.request.get(`${base}/firm/calendar.ics`, { maxRedirects: 0 })).status(), 307);
  assert.equal((await anonymous.request.get(`${base}/api/v1/invoices`)).status(), 401);
  await anonymous.close();

  const viewer = await browser.newContext();
  await viewer.addCookies([{ name: "session", value: session("viewer"), url: base }, { name: "company", value: "other", url: base }]);
  assert.equal((await viewer.request.get(`${base}/api/backup`)).status(), 403);
  const calendar = await viewer.request.get(`${base}/firm/calendar.ics`);
  assert.equal(calendar.status(), 200);
  assert.ok(!(await calendar.text()).includes("Секретна тестова фирма"));
  const page = await viewer.newPage();
  await page.goto(`${base}/invoices/new`, { waitUntil: "networkidle" });
  assert.ok(!(await page.locator("body").innerText()).includes("Секретна тестова фирма"));
  await page.locator("select[name=party_id]").selectOption({ label: "Кафе Лале ООД" });
  await page.locator("input[name=line_desc]").fill("Забранена тестова фактура");
  await page.locator("input[name=line_price]").fill("100");
  const response = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/invoices/new"));
  await page.getByRole("button", { name: "Издай фактурата" }).click();
  assert.ok((await response).status() >= 400);
  await viewer.close();

  const accountant = await browser.newContext();
  await accountant.addCookies([{ name: "session", value: session("accountant"), url: base }, { name: "company", value: "main", url: base }]);
  assert.equal((await accountant.request.get(`${base}/api/backup`)).status(), 200);
  await accountant.addCookies([{ name: "company", value: "other", url: base }]);
  assert.equal((await accountant.request.get(`${base}/api/backup`)).status(), 403);
  await accountant.close();

  const admin = await browser.newContext();
  await admin.addCookies([{ name: "session", value: session("admin"), url: base }, { name: "company", value: "main", url: base }]);
  const adminPage = await admin.newPage();
  await adminPage.goto(`${base}/invoices`, { waitUntil: "networkidle" });
  assert.ok(!(await adminPage.locator("body").innerText()).includes("Забранена тестова фактура"));
  await adminPage.goto(`${base}/settings/api`, { waitUntil: "networkidle" });
  await adminPage.getByPlaceholder("Онлайн магазин").fill("тест само четене");
  await adminPage.locator("select[name=scope]").selectOption("read");
  await adminPage.getByRole("button", { name: "Нов ключ" }).click();
  const code = adminPage.locator("code").filter({ hasText: /^ak_main_/ }).first();
  await code.waitFor();
  const key = (await code.innerText()).trim();
  assert.equal((await admin.request.get(`${base}/api/v1/invoices`, { headers: { authorization: `Bearer ${key}` } })).status(), 200);
  assert.equal((await admin.request.post(`${base}/api/v1/invoices`, { headers: { authorization: `Bearer ${key}` }, data: {} })).status(), 403);
  await admin.close();
  console.log("Успешно: неоторизиран достъп, изолация на фирми, права за запис и API ключ само за четене.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  if (server.exitCode === null) await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(5000)]);
  await rm(path.join(process.cwd(), testDist), { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
}
