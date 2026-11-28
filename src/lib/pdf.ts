import "server-only";
import type { Browser } from "playwright-core";

// Директно генериране на PDF: страницата за печат се отваря в браузър без прозорец (Chrome/Edge/Chromium)
// и се запазва като PDF с A4 и печатните стилове. Път до браузъра може да се зададе с PDF_BROWSER.

let browser: Promise<Browser> | null = null;

const MAC_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
];
const LINUX_PATHS = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/opt/pw-browsers/chromium"];

async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const { existsSync } = await import("node:fs");
  const args = ["--no-sandbox", "--disable-dev-shm-usage"];
  const tries: (() => Promise<Browser>)[] = [];
  if (process.env.PDF_BROWSER) tries.push(() => chromium.launch({ executablePath: process.env.PDF_BROWSER, args }));
  for (const p of [...MAC_PATHS, ...LINUX_PATHS]) if (existsSync(p)) tries.push(() => chromium.launch({ executablePath: p, args }));
  tries.push(() => chromium.launch({ channel: "chrome", args }), () => chromium.launch({ channel: "msedge", args }), () => chromium.launch({ args }));
  let last: unknown;
  for (const t of tries) { try { return await t(); } catch (e) { last = e; } }
  throw new Error("Не намерих браузър (Chrome, Edge или Chromium) за създаване на PDF. Инсталирайте Google Chrome или задайте PDF_BROWSER. " + String((last as Error)?.message ?? "").split("\n")[0]);
}

async function getBrowser() {
  if (browser) {
    const b = await browser.catch(() => null);
    if (b?.isConnected()) return b;
  }
  browser = launch();
  browser.catch(() => { browser = null; });
  return browser;
}

/** Отваря адреса от същия сървър със същите бисквитки (вход, фирма) и връща PDF. */
export async function renderPdf(origin: string, path: string, cookies: { name: string; value: string }[]) {
  const b = await getBrowser();
  const ctx = await b.newContext({ locale: "bg-BG", timezoneId: "Europe/Sofia" });
  try {
    if (cookies.length) await ctx.addCookies(cookies.map((c) => ({ ...c, url: origin })));
    const page = await ctx.newPage();
    const res = await page.goto(origin + path, { waitUntil: "networkidle", timeout: 30000 });
    if (!res || res.status() >= 400) throw new Error(`Страницата не се отвори (код ${res?.status() ?? "?"}).`);
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => document.fonts?.ready);
    return await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, margin: { top: "16mm", bottom: "16mm", left: "15mm", right: "15mm" } });
  } finally {
    await ctx.close().catch(() => {});
  }
}
