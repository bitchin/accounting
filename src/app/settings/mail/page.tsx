import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { currentRole } from "@/lib/access";
import { mailSettings } from "@/lib/mail-settings";
import { saveMailAction, sendTestMailAction, verifyMailAction } from "@/lib/mail-actions";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";
export default async function MailSettingsPage({ searchParams }: { searchParams: Promise<{ err?: string; detail?: string; saved?: string; verified?: string; test_sent?: string }> }) {
  const { user } = await currentRole();
  if (!user.admin) redirect("/settings");
  const sp = await searchParams, c = mailSettings();
  return <>
    <Link href="/settings" className="text-sm font-medium text-slate-500 hover:underline">← Данни за фирмата</Link>
    <PageHeader title="Изпращане на имейли" subtitle="Настройките важат за всички фирми в тази инсталация." />
    <Notice err={sp.err} ok={sp.test_sent ? "SMTP сървърът прие пробното писмо. Проверете и папката Спам в пощата на получателя." : sp.verified ? "Връзката със сървъра е успешна. Не е изпратено писмо." : sp.saved ? "Настройките са запазени. Проверете връзката." : undefined} />
    {sp.err && sp.detail && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-700"><strong>Технически детайли:</strong> {sp.detail}</p>}
    <Card className="max-w-2xl p-5 md:p-6">
      {c.user && !c.pass && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Остава да въведете SMTP паролата, след което проверете връзката.</p>}
      {c.port === 465 && c.ignoreTLS && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Порт 465 обикновено изисква SSL/TLS. За опит без TLS изберете подходящ порт от доставчика.</p>}
      <form action={saveMailAction} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">SMTP сървър<input name="host" required defaultValue={c.host} placeholder="mail.example.com" className={input + " mt-1"} /></label>
        <label className="text-sm">Порт<input name="port" type="number" min="1" max="65535" required defaultValue={c.port} className={input + " mt-1"} /></label>
        <label className="text-sm">Защита<select name="secure" defaultValue={c.secure ? "ssl" : c.ignoreTLS ? "plain" : "starttls"} className={input + " mt-1"}><option value="starttls">STARTTLS (обикновено 587)</option><option value="ssl">SSL/TLS (обикновено 465)</option><option value="plain">Без TLS (некриптирана връзка)</option></select></label>
        <label className="text-sm">Имейл на подателя<input name="from" type="email" required defaultValue={c.from} className={input + " mt-1"} /></label>
        <label className="text-sm">Потребителско име<input name="user" defaultValue={c.user} autoComplete="username" className={input + " mt-1"} /></label>
        <label className="text-sm">SMTP парола<input name="pass" type="password" autoComplete="new-password" placeholder={c.pass ? "Запазена — оставете празно за без промяна" : "Въведете паролата"} className={input + " mt-1"} /></label>
        <div className="sm:col-span-2"><button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white">Запази настройките</button></div>
      </form>
      {c.host && c.from && <form action={verifyMailAction} className="mt-4"><button className="h-11 rounded-xl bg-white px-5 text-sm font-semibold ring-1 ring-slate-200">Провери връзката</button></form>}
      {c.host && c.from && <form action={sendTestMailAction} className="mt-5 space-y-3 border-t border-slate-200 pt-5"><h2 className="font-semibold">Изпратете пробно писмо</h2><p className="text-sm text-slate-600">Ще изпратим само тестово съобщение, без фактура и клиентски данни.</p><label className="block text-sm">Имейл на получателя<input type="email" name="to" required placeholder="vasheto-ime@example.com" className={input + " mt-1"} /></label><button className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Изпрати пробно писмо</button></form>}
      <p className="mt-4 text-xs text-amber-800">При „Без TLS“ паролата и съдържанието на писмата може да бъдат прочетени по мрежата. Използвайте само ако знаете, че връзката е защитена по друг начин.</p>
      <p className="mt-2 text-xs text-slate-500">Проверката не изпраща писмо. Паролата се съхранява криптирана с ключа на инсталацията; за възстановяване пазете и ключа за вход заедно с пълния архив на данните.</p>
    </Card>
  </>;
}
