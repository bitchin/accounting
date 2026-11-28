import "server-only";
// Обща обвивка на заявките към /api/v1: ключ, права, ограничение на честотата, повторяеми заявки (Idempotency-Key), грешки в JSON.
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { PGlite } from "@electric-sql/pglite";
import { verifyApiKey, type ApiKey } from "./api-keys";
import { ApiError } from "./api-invoices";
import { allow, lockedFor, noteFail } from "./rate-limit";
import { userMessage } from "./user-error";
import { logError } from "./errlog";
import { finishIdempotency, reserveIdempotency } from "./api-idempotency";

export type ApiCtx = { pg: PGlite; key: ApiKey; companyId: string; body: Buffer; req: NextRequest; source: string };

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new NextResponse(JSON.stringify(data, null, 2), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
export const apiError = (status: number, code: string, message: string, field?: string) => json({ error: { code, message, ...(field ? { field } : {}) } }, status);

const ip = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";

export async function withApi(req: NextRequest, scope: "read" | "write", fn: (c: ApiCtx) => Promise<NextResponse>): Promise<NextResponse> {
  const ipKey = `ip:api:${ip(req)}`;
  if (lockedFor([ipKey]) > 0) return apiError(429, "too_many_failures", "Твърде много заявки с грешен ключ. Опитайте след 15 минути.");
  const auth = req.headers.get("authorization");
  const raw = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7) : req.headers.get("x-api-key");
  let v: Awaited<ReturnType<typeof verifyApiKey>> = null;
  try { v = await verifyApiKey(raw); } catch { v = null; }
  if (!v) { noteFail([ipKey]); return apiError(401, "unauthorized", "Липсва или е невалиден API ключ. Изпратете го в заглавката Authorization: Bearer <ключ>."); }
  if (scope === "write" && v.key.scope !== "write") return apiError(403, "forbidden", "Този ключ е само за четене.");
  if (!allow(`api:${v.companyId}:${v.key.id}`, 120)) return apiError(429, "rate_limited", "Повече от 120 заявки в минута. Изчакайте малко.");
  const body = req.method === "GET" || req.method === "HEAD" ? Buffer.alloc(0) : Buffer.from(await req.arrayBuffer());
  if (body.length > 10_000_000) return apiError(413, "too_large", "Заявката е над 10 MB.");
  const ctx: ApiCtx = { pg: v.pg, key: v.key, companyId: v.companyId, body, req, source: `API: ${v.key.name}` };

  // Повторяема заявка: една и съща Idempotency-Key връща същия отговор, без да създава втори документ.
  const idem = req.method === "POST" ? req.headers.get("idempotency-key")?.trim() : null;
  if (idem && idem.length > 200) return apiError(422, "validation", "Idempotency-Key е до 200 знака.");
  const reqHash = idem ? createHash("sha256").update(req.method + " " + req.nextUrl.pathname + req.nextUrl.search + "\n").update(body).digest("hex") : "";
  if (idem) {
    const reservation = await reserveIdempotency(v.pg, v.key.id, idem, reqHash);
    if (reservation.kind === "mismatch") return apiError(422, "idempotency_mismatch", "Същата Idempotency-Key е използвана с различна заявка.");
    if (reservation.kind === "pending") return apiError(409, "idempotency_pending", "Заявката се обработва или резултатът ѝ е неизвестен. Проверете резултата преди повторен опит.");
    if (reservation.kind === "replay") return json(reservation.body, reservation.status, { "idempotent-replay": "true" });
  }
  let res: NextResponse;
  try {
    res = await fn(ctx);
  } catch (e) {
    if (e instanceof ApiError) res = apiError(e.status, e.code, e.message, e.field);
    else {
      const um = userMessage((e as { digest?: string })?.digest);
      if (um) res = apiError(422, "rejected", um);
      else {
        try { logError(`API ${req.method} ${req.nextUrl.pathname}`, e); } catch { /* без дневник */ }
        res = apiError(500, "server_error", "Вътрешна грешка. Тя е записана в дневника на грешките.");
      }
    }
  }
  if (idem && res.status < 500 && (res.headers.get("content-type") ?? "").includes("json")) {
    const text = await res.clone().text();
    await finishIdempotency(v.pg, v.key.id, idem, res.status, text);
    await v.pg.query("delete from api_idem where status <> 0 and created_at < now() - interval '30 days'");
  }
  return res;
}

export function readJson(c: ApiCtx): unknown {
  try { return JSON.parse(c.body.toString("utf8") || "null"); } catch { throw new ApiError(400, "bad_json", "Тялото на заявката не е валиден JSON."); }
}
