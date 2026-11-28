import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ShieldCheck } from "lucide-react";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { authDisabled, PENDING_COOKIE, readPending } from "@/lib/auth";
import { login2fa } from "@/lib/auth-actions";
import { AuthBox } from "@/components/AuthBox";
import { safeLocalPath } from "@/lib/security-policy";

export const dynamic = "force-dynamic";

export default async function Login2fa({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  if (authDisabled()) redirect("/");
  const sp = await searchParams;
  const next = safeLocalPath(sp.next ?? "/");
  if (!(await readPending((await cookies()).get(PENDING_COOKIE)?.value)))
    redirect(`/login?next=${encodeURIComponent(next)}&err=${encodeURIComponent("Времето за кода изтече. Влезте отново.")}`);
  return (
    <AuthBox title="Код за вход" subtitle="Отворете приложението за кодове на телефона (Google Authenticator, Microsoft Authenticator и др.) и въведете 6-те цифри за „Счетоводство“">
      <Notice err={sp.err} />
      <form action={login2fa} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <label className="block text-sm font-medium">Код
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus placeholder="123 456" className={input + " mt-1 text-center text-2xl tracking-[0.3em]"} />
        </label>
        <button className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><ShieldCheck size={18} />Потвърди</button>
      </form>
      <p className="mt-4 text-center text-xs text-slate-500">Нямате телефона? Собственикът на фирмата може да ви даде нова парола от „Потребители“. Това изключва и кода, после го включвате наново.</p>
    </AuthBox>
  );
}
