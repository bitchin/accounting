import Link from "next/link";
import { AlertTriangle, CalendarDays, CheckCircle2, Download, Mail } from "lucide-react";
import { Badge, Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { allDeadlines } from "@/lib/deadlines";
import { allowedCompanies, dbFor } from "@/lib/db";
import { ensureInbox } from "@/lib/inbox";
import { NOW } from "@/lib/queries";
import { mailConfigured } from "@/lib/mail";
import { openInCompany, remindCompany } from "@/lib/firm-actions";
import { longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const kindTone = { vat: "sky", payroll: "green", noi: "red", hr: "amber", annual: "slate", tax: "amber", task: "violet" } as const;
const kindLabel = { vat: "ДДС", payroll: "Заплати", noi: "НОИ", hr: "Персонал", annual: "Годишно", tax: "Данъци", task: "Задача" } as const;

export default async function Firm({ searchParams }: { searchParams: Promise<{ err?: string; sent?: string; c?: string; all?: string }> }) {
  const sp = await searchParams;
  const companies = await allowedCompanies();
  const all = await allDeadlines(NOW.date);
  const shown = all.filter((d) => (!sp.c || d.company.id === sp.c) && (sp.all || !d.done));
  const overdue = all.filter((d) => !d.done && d.date < NOW.date);
  const pending = await Promise.all(companies.map(async (c) => {
    try { const pg = await dbFor(c.id); await ensureInbox(pg); return (await pg.query<{ n: number }>("select count(*)::int n from inbox_docs where status='pending' and not deleted")).rows[0].n; } catch { return 0; }
  }));
  const emails = await Promise.all(companies.map(async (c) => { try { return (await (await dbFor(c.id)).query<{ email: string }>("select email from settings limit 1")).rows[0]?.email ?? ""; } catch { return ""; } }));
  const smtp = mailConfigured();
  const byMonth = new Map<string, typeof shown>();
  for (const d of shown) { const k = d.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k)!.push(d); }

  return (
    <>
      <PageHeader title="Счетоводна кантора" subtitle={`${companies.length} фирми · общ календар на сроковете и документи от клиентите`}
        action={<a href="/firm/calendar.ics" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={18} />Към календара на телефона</a>} />
      <Notice err={sp.err} ok={sp.sent && `Напомнянето до ${sp.sent} е изпратено.`} />
      {overdue.length > 0 && <div className="mb-5 flex gap-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-900 ring-1 ring-rose-100"><AlertTriangle size={20} className="shrink-0 text-rose-600" />Просрочени: {overdue.length}. {overdue.slice(0, 3).map((d) => `${d.title} (${d.company.name})`).join(", ")}{overdue.length > 3 ? "…" : ""}</div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-5">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
            <Link href={`/firm${sp.all ? "?all=1" : ""}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", !sp.c ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>Всички фирми</Link>
            {companies.map((c) => <Link key={c.id} href={`/firm?c=${c.id}${sp.all ? "&all=1" : ""}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", sp.c === c.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{c.name}</Link>)}
            <Link href={`/firm?${sp.c ? `c=${sp.c}&` : ""}${sp.all ? "" : "all=1"}`} className="shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 ring-1 ring-slate-200">{sp.all ? "Скрий изпълнените" : "Покажи и изпълнените"}</Link>
          </div>
          {shown.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма срокове в следващите 75 дни.</Card>}
          {[...byMonth].map(([k, list]) => (
            <Card key={k} className="p-4 md:p-5">
              <h2 className="mb-2 flex items-center gap-2 font-semibold"><CalendarDays size={18} />{longDate(`${k}-01`).replace(/^1 /, "")}</h2>
              <ul className="divide-y divide-slate-100">
                {list.map((d, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-3 py-2.5">
                    <div className={cx("w-14 shrink-0 text-center", d.done ? "text-slate-400" : d.date < NOW.date ? "text-rose-700" : "text-slate-900")}><p className="text-lg font-semibold leading-none">{Number(d.date.slice(8))}</p><p className="text-[11px]">{d.date < NOW.date && !d.done ? "просрочен" : ""}</p></div>
                    <div className="min-w-0 flex-1">
                      <p className={cx("font-medium", d.done && "text-slate-400 line-through")}>{d.title}</p>
                      <p className="truncate text-xs text-slate-500">{d.company.name} · {d.detail}</p>
                    </div>
                    <Badge tone={kindTone[d.kind]}>{kindLabel[d.kind]}</Badge>
                    {d.done ? <CheckCircle2 size={18} className="text-emerald-600" /> : <form action={openInCompany}><input type="hidden" name="id" value={d.company.id} /><input type="hidden" name="href" value={d.href} /><button className="rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50">Отвори</button></form>}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Фирми</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {companies.map((c, i) => {
                const open = all.filter((d) => d.company.id === c.id && !d.done && d.date <= new Date(Date.parse(NOW.date) + 30 * 864e5).toISOString().slice(0, 10));
                const text = `Здравейте,\n\nПредстоящи срокове за ${c.name}:\n\n${open.map((d) => `• ${d.date.split("-").reverse().join(".")} – ${d.title}`).join("\n")}\n\nМоля, изпратете документите навреме.`;
                return (
                  <li key={c.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2"><b className="truncate font-medium">{c.name}</b><span className="shrink-0 text-xs text-slate-500">{open.length} срока · {pending[i]} документа</span></div>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <form action={openInCompany}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="href" value="/inbox" /><button className="text-xs font-semibold text-emerald-700 hover:underline">Документи</button></form>
                      {open.length > 0 && (smtp && emails[i] ? <form action={remindCompany}><input type="hidden" name="id" value={c.id} /><button className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:underline"><Mail size={12} />Напомни по имейл</button></form>
                        : emails[i] ? <a href={`mailto:${emails[i]}?subject=${encodeURIComponent(`Срокове за ${c.name}`)}&body=${encodeURIComponent(text)}`} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:underline"><Mail size={12} />Отвори в пощата</a>
                        : <span className="text-xs text-slate-400">без имейл в Настройки</span>)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Explain title="Напомняния на телефона">
            Бутонът „Към календара на телефона“ сваля всички неизпълнени срокове като календарен файл. Отворете го на телефона и той ще ви напомни 2 дни преди всеки срок. Свалете го отново, когато се появят нови срокове.
          </Explain>
        </div>
      </div>
    </>
  );
}
