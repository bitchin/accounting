// Service worker: приложението се отваря и без интернет (последно видените страници),
// а снимките на бележки чакат в телефона, докато се появи връзка (виж /inbox).
const VERSION = "v2";
const SHELL = `shell-${VERSION}`;
const PAGES = `pages-${VERSION}`;
const PRECACHE = ["/offline", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, PAGES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return; // формите и действията винаги отиват към сървъра
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // данни и файлове с лични данни не се кешират
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/inbox/file/") || url.pathname.startsWith("/attachments/") || url.pathname.startsWith("/logout")) return;

  // Next dev използва имена без хеш: кеширане би запазило несъвместим JavaScript след обновяване.
  if (url.pathname.startsWith("/_next/static/")) return;
  if (/\.(png|svg|ico|woff2?|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.open(SHELL).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // страници: първо от мрежата, при липса на връзка последното копие или /offline
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected && !url.pathname.startsWith("/login")) { const c = await caches.open(PAGES); c.put(req, res.clone()); trim(PAGES, 40); }
        return res;
      } catch {
        return (await caches.match(req)) || (await caches.match("/offline")) || new Response("Няма връзка", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
      }
    })());
  }
});

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await c.delete(k);
}

// Изход от програмата: изчистваме кешираните страници (съдържат данни на фирмата).
self.addEventListener("message", (e) => {
  if (e.data === "clear") e.waitUntil(caches.delete(PAGES));
});
