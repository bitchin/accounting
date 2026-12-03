// .mjs, а не .ts: на сървъра няма TypeScript (npm ci --omit=dev)
/** @type {import("next").NextConfig} */
const nextConfig = {
  // Тестовите сървъри имат отделна компилация и не променят файловете на работещата програма.
  distDir: /^\.next-test-[a-zA-Z0-9-]+$/.test(process.env.NEXT_TEST_DIST_DIR || "") ? process.env.NEXT_TEST_DIST_DIR : ".next",
  // външни пакети: ако някой липсва, спира само функцията, която го ползва
  serverExternalPackages: ["@electric-sql/pglite", "@anthropic-ai/sdk", "zod", "nodemailer", "playwright-core", "docx"],
  // заглавки за сигурност: страницата не може да се вгражда в чужд сайт, браузърът не „познава“ типа на файловете,
  // формите се пращат само към този адрес, HTTPS се помни за година
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
      ],
    }];
  },
  experimental: {
    // снимки и PDF на фактури; домейните, от които се приемат формите (зад proxy)
    serverActions: { bodySizeLimit: "12mb", allowedOrigins: (process.env.APP_URL ? [new URL(process.env.APP_URL).host] : []) },
  },
};

export default nextConfig;
