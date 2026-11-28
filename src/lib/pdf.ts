import "server-only";
import type { Browser } from "playwright-core";

// Директно генериране на PDF: страницата за печат се отваря в браузър без прозорец (Chrome/Edge/Chromium)
// и се запазва като PDF с A4 и печатните стилове. Път до браузъра може да се зададе с PDF_BROWSER.
// На сървъра браузърът се слага без root с: bash tools/pdf-setup.sh (в ~/.cache/ms-playwright).
// Ако там липсват системни библиотеки, те може да се сложат в папка pdf-libs/ до приложението
// (или в PDF_LIB_DIR) и се подават на браузъра чрез LD_LIBRARY_PATH.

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
  const { join } = await import("node:path");
  const args = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote"];
  const libDir = process.env.PDF_LIB_DIR || join(process.cwd(), "pdf-libs");
  const env = existsSync(libDir)
    ? { ...process.env, LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") } as Record<string, string>
    : undefined;
  const opts = { args, env, timeout: 20000 };
  const tries: (() => Promise<Browser>)[] = [];
  if (process.env.PDF_BROWSER) tries.push(() => chromium.launch({ ...opts, executablePath: process.env.PDF_BROWSER }));
  // браузърът от tools/pdf-setup.sh (същата версия като playwright-core) е първи на Linux
  tries.push(() => chromium.launch(opts));
  for (const p of [...MAC_PATHS, ...LINUX_PATHS]) if (existsSync(p)) tries.push(() => chromium.launch({ ...opts, executablePath: p }));
  tries.push(() => chromium.launch({ ...opts, channel: "chrome" }), () => chromium.launch({ ...opts, channel: "msedge" }));
  const errs: string[] = [];
  for (const t of tries) { try { return await t(); } catch (e) { errs.push(String((e as Error)?.message ?? e)); } }
  // най-полезна е грешката на браузъра от tools/pdf-setup.sh, ако е инсталиран (напр. липсваща библиотека)
  const why = errs.find((m) => /error while loading shared libraries|cannot open shared object/i.test(m)) ?? errs[0] ?? "";
  console.error("[pdf] браузърът не стартира:\n" + errs.join("\n---\n"));
  throw new Error("Не намерих работещ браузър (Chrome, Edge или Chromium) за създаване на PDF. На компютър инсталирайте Google Chrome; на сървъра пуснете bash tools/pdf-setup.sh. " + (why.split("\n").find((l) => l.trim()) ?? ""));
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

type Page = import("playwright-core").Page;

/** Отваря адреса от същия сървър със същите бисквитки (вход, фирма) в печатен изглед и подава страницата на fn. */
export async function withPrintPage<T>(origin: string, path: string, cookies: { name: string; value: string }[], fn: (page: Page) => Promise<T>): Promise<T> {
  const b = await getBrowser();
  const ctx = await b.newContext({ locale: "bg-BG", timezoneId: "Europe/Sofia" });
  try {
    if (cookies.length) await ctx.addCookies(cookies.map((c) => ({ ...c, url: origin })));
    const page = await ctx.newPage();
    const res = await page.goto(origin + path, { waitUntil: "networkidle", timeout: 30000 });
    if (!res || res.status() >= 400) throw new Error(`Страницата не се отвори (код ${res?.status() ?? "?"}).`);
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => document.fonts?.ready);
    return await fn(page);
  } finally {
    await ctx.close().catch(() => {});
  }
}

const SHEET_PX = 680; // ширина на текста върху A4 (210 − 2×15 mm) при 96 точки на инч

/** Страницата като PDF (A4, печатните стилове; полетата и колонтитулът на бланката идват от @page). */
export function renderPdf(origin: string, path: string, cookies: { name: string; value: string }[]) {
  return withPrintPage(origin, path, cookies, async (page) => {
    // широка таблица (много колони) не бива да се реже вдясно: тогава целият лист се смалява, докато се събере
    // (при по-широк лист някои таблици минават на по-едър шрифт, затова се мери няколко пъти)
    let scale = 1;
    for (let i = 0; i < 4 && scale > 0.5; i++) {
      await page.setViewportSize({ width: Math.round(SHEET_PX / scale), height: 1100 });
      const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll("table")].map((t) => t.scrollWidth)));
      if (wide <= SHEET_PX / scale + 1) break;
      scale = Math.max(0.5, Math.floor((SHEET_PX / wide) * 100) / 100);
    }
    return page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, scale, margin: { top: "16mm", bottom: "16mm", left: "15mm", right: "15mm" } });
  });
}
