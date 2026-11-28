import { notFound } from "next/navigation";
import { Mail, Send } from "lucide-react";
import PrintSheet from "@/components/PrintSheet";
import Notice from "@/components/Notice";
import { reminderText } from "@/lib/reminder";
import { sendReminder } from "@/lib/banking-actions";
import { mailConfigured } from "@/lib/mail";
import { longDate, money } from "@/lib/format";
import { NOW } from "@/lib/queries";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function Reminder({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; sent?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const r = await reminderText(id);
  if (!r) notFound();
  const d = r.data, c = d.company;
  const smtp = mailConfigured();
  const bg = (x: string) => x.split("-").reverse().join(".");
  const mailto = d.party.email ? `mailto:${d.party.email}?subject=${encodeURIComponent(`Покана за плащане – ${c.name}`)}&body=${encodeURIComponent(r.text)}` : "";
  return (
    <>
      <Notice err={sp.err} ok={sp.sent && (sp.sent === "email" ? "Поканата е изпратена по имейл." : "Отбелязано като изпратено.")} />
      <div className="mb-5 rounded-2xl bg-white p-4 ring-1 ring-slate-200 print:hidden">
        <form action={sendReminder} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <input type="hidden" name="party_id" value={id} />
          <label className="text-sm">Имейл на клиента<input name="email" type="email" defaultValue={d.party.email ?? ""} placeholder="office@klient.bg" className={input + " mt-1"} /></label>
          {smtp ? <button name="channel" value="email" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"><Send size={16} />Изпрати по имейл</button>
            : mailto ? <a href={mailto} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"><Mail size={16} />Отвори в пощата</a> : null}
          <button name="channel" value="letter" className="h-12 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{smtp ? "Запази имейла / отбележи като изпратена" : "Запази имейла и отбележи като изпратена"}</button>
        </form>
        {!smtp && <p className="mt-2 text-xs text-slate-500">Автоматичното изпращане не е настроено (SMTP). „Отвори в пощата“ подготвя писмото във вашата поща. Можете и да отпечатате поканата.</p>}
      </div>
      <PrintSheet back="/debtors" backLabel="Длъжници">
        <div className="flex flex-wrap justify-between gap-4 text-sm"><div><p className="font-semibold">{c.name}</p><p>ЕИК {c.eik}</p><p>{c.address}</p></div><div className="text-right"><p>До: <b>{d.party.name}</b></p>{d.party.eik && <p>ЕИК {d.party.eik}</p>}</div></div>
        <h1 className="mt-8 text-center text-xl font-bold">ПОКАНА ЗА ДОБРОВОЛНО ИЗПЪЛНЕНИЕ</h1>
        <p className="mt-1 text-center text-sm">{longDate(NOW.date)}</p>
        <p className="mt-6 text-sm leading-relaxed">Уважаеми партньори,</p>
        <p className="mt-2 text-sm leading-relaxed">Според нашите счетоводни данни към {bg(NOW.date)} имате следните неплатени задължения към {c.name} с изтекъл падеж:</p>
        <table className="mt-4 w-full border-collapse text-sm">
          <thead><tr className="border-b border-slate-300 text-left"><th className="py-2">Фактура</th><th>Дата</th><th>Падеж</th><th className="text-right">Дни</th><th className="text-right">Остава</th></tr></thead>
          <tbody>{d.invoices.map((i) => <tr key={i.id} className="border-b border-slate-100"><td className="py-2">{i.number}</td><td>{bg(i.date)}</td><td>{bg(i.due)}</td><td className="text-right">{i.daysLate}</td><td className="text-right">{money(i.left)}</td></tr>)}</tbody>
          <tfoot><tr className="font-semibold"><td className="py-2" colSpan={4}>Общо</td><td className="text-right">{money(d.total)}</td></tr></tfoot>
        </table>
        <p className="mt-4 text-sm leading-relaxed">Моля, преведете сумата до <b>{bg(r.deadline)}</b> по банкова сметка {c.iban || "…………………"}{c.bank ? `, ${c.bank}` : ""}.</p>
        <p className="mt-2 text-sm leading-relaxed">При неплащане в срок ще търсим законната лихва за забава ({String(d.rate).replace(".", ",")}% годишно, към днешна дата {money(d.interest)}) и ще предприемем действия за принудително събиране. Ако вече сте платили, моля, не обръщайте внимание на тази покана.</p>
        <div className="mt-16 text-sm"><p>С уважение,</p><p className="mt-10 w-64 border-t border-slate-400 pt-1">{c.manager || "Управител"}, {c.name}</p></div>
      </PrintSheet>
    </>
  );
}
