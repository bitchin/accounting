import { redirect } from "next/navigation";
import { LogIn } from "lucide-react";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { authDisabled, getUser, hasUsers } from "@/lib/auth";
import { login } from "@/lib/auth-actions";
import { AuthBox } from "@/components/AuthBox";
import { safeLocalPath } from "@/lib/security-policy";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  if (authDisabled()) redirect("/");
  if (!hasUsers()) redirect("/setup");
  const sp = await searchParams;
  if (await getUser()) redirect(safeLocalPath(sp.next ?? "/"));
  return (
    <AuthBox title="Вход" subtitle="Влезте с потребителското си име и парола">
      <Notice err={sp.err} />
      <form action={login} className="space-y-4">
        <input type="hidden" name="next" value={sp.next ?? "/"} />
        <label className="block text-sm font-medium">Потребителско име<input name="username" autoComplete="username" autoCapitalize="none" required className={input + " mt-1"} /></label>
        <label className="block text-sm font-medium">Парола<input name="password" type="password" autoComplete="current-password" required className={input + " mt-1"} /></label>
        <button className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><LogIn size={18} />Влез</button>
      </form>
      <p className="mt-4 text-center text-xs text-slate-500">Забравена парола? Помолете собственика на фирмата да я смени от „Потребители“.</p>
    </AuthBox>
  );
}
