import { redirect } from "next/navigation";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { authDisabled, hasUsers } from "@/lib/auth";
import { setupOwner } from "@/lib/auth-actions";
import { AuthBox } from "@/components/AuthBox";

export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  if (authDisabled()) redirect("/");
  if (hasUsers()) redirect("/login");
  const sp = await searchParams;
  return (
    <AuthBox title="Първи вход" subtitle="Създайте профила на собственика. Той ще има достъп до всички фирми и ще добавя другите хора.">
      <Notice err={sp.err} />
      <form action={setupOwner} className="space-y-4">
        <label className="block text-sm font-medium">Вашето име<input name="name" autoComplete="name" placeholder="Иван Петров" className={input + " mt-1"} /></label>
        <label className="block text-sm font-medium">Потребителско име<input name="username" autoComplete="username" autoCapitalize="none" required placeholder="ivan" className={input + " mt-1"} /></label>
        <label className="block text-sm font-medium">Парола (поне 8 знака)<input name="password" type="password" autoComplete="new-password" required minLength={8} className={input + " mt-1"} /></label>
        <label className="block text-sm font-medium">Повторете паролата<input name="password2" type="password" autoComplete="new-password" required minLength={8} className={input + " mt-1"} /></label>
        <button className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Създай и влез</button>
      </form>
    </AuthBox>
  );
}
