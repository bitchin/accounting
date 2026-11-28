import { cookies } from "next/headers";
import { logError } from "@/lib/errlog";
import { secret } from "@/lib/auth";
import { readSession, SESSION_COOKIE } from "@/lib/session-token";
import { allow, clientIp } from "@/lib/rate-limit";

// Грешки от браузъра (телефон или компютър). Само от влезли потребители и най-много 30 на минута от адрес,
// за да не може някой отвън да напълни дневника с измислени грешки.
export async function POST(req: Request) {
  try {
    const authOff = process.env.AUTH_DISABLED === "1";
    if (!authOff && !(await readSession((await cookies()).get(SESSION_COOKIE)?.value, secret()))) return new Response(null, { status: 204 });
    if (!allow(`log:${await clientIp()}`, 30)) return new Response(null, { status: 204 });
    const b = await req.json();
    const e = new Error(String(b.message ?? "Грешка в браузъра").slice(0, 2000));
    e.stack = String(b.stack ?? "").slice(0, 4000) || e.stack;
    logError("browser", e, { url: String(b.url ?? "").slice(0, 300), digest: b.digest ? String(b.digest) : undefined, agent: req.headers.get("user-agent")?.slice(0, 200) });
  } catch {}
  return new Response(null, { status: 204 });
}
