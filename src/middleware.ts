import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION_COOKIE } from "@/lib/session-token";

// Без вход: пренасочва към /login. Тук (edge) проверяваме подписа само ако има AUTH_SECRET;
// пълната проверка (подпис, потребител, роля) се прави на сървъра при всеки достъп до данните.
// /api/v1 се пази с API ключ (src/lib/api-http.ts), не с вход.
const PUBLIC = ["/login", "/setup", "/api/log", "/api/health", "/offline", "/api/v1"];

export async function middleware(req: NextRequest) {
  // адресът се подава на сървъра, за да може да се проверят правата по раздели (и за действията от формите)
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  const next = () => NextResponse.next({ request: { headers } });
  if (process.env.AUTH_DISABLED === "1") return next();
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return next();
  const s = await readSession(req.cookies.get(SESSION_COOKIE)?.value, process.env.AUTH_SECRET || undefined);
  if (s) return next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Не сте влезли." }, { status: 401 });
  // зад Apache proxy сървърът слуша на 127.0.0.1, затова домейнът идва от X-Forwarded-Host (протоколът е https;
  // X-Forwarded-Proto не помага, Next.js сам го слага на http)
  const fh = req.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const origin = fh ? `${/^(localhost|127\.|\[::1\])/.test(fh) ? "http" : "https"}://${fh}` : process.env.APP_URL || req.nextUrl.origin;
  const to = new URL("/login" + (pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`), origin);
  return NextResponse.redirect(to);
}

export const config = {
  // всичко без /_next и статичните файлове (с разширение)
  matcher: ["/((?!_next/|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)", "/firm/calendar.ics"],
};
