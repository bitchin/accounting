import Link from "next/link";
import { AlertTriangle, ArrowLeft, Download, Mail, Send } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { db } from "@/lib/db";
import { getCompany, payrollMonth, NOW } from "@/lib/queries";
import { ensureTimesheet } from "@/lib/timesheet";
import { sendPayslips } from "@/lib/payslip-actions";
import { mailConfigured } from "@/lib/mail";
import { slipText } from "@/lib/payslip";
import { bicFor } from "@/lib/bankfiles";
import { money, monthName, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Payslips({ searchParams }: { searchParams: Promise<{ p?: string; err?: string; sent?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const pg = await db();
  await ensureTimesheet(pg);
  const [{ lines, approved }, company] = await Promise.all([payrollMonth(y, m), getCompany()]);
  const info = new Map((await pg.query<{ id: number; email: string | null; iban: string | null }>("select id, email, iban from employees")).rows.map((r) => [r.id, r]));
  const sentMap = new Map((await pg.query<{ employee_id: number; sent_at: string }>("select employee_id, sent_at::text from payslip_sent where year=$1 and month=$2", [y, m])).rows.map((r) => [r.employee_id, r.sent_at]));
  const period = `${monthName(m - 1)} ${y}`;
  const noIban = lines.filter((l) => !info.get(l.id)?.iban);
  const withEmail = lines.filter((l) => info.get(l.id)?.email);
  const total = lines.filter((l) => info.get(l.id)?.iban).reduce((s, l) => s + l.payable, 0);
  const smtp = mailConfigured();
  const hidden = <><input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} /></>;

  return (
    <>
      <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title={`Изплащане и фишове · ${period}`} subtitle="Файл за банката с всички преводи и фишове по имейл до служителите" />
      <Notice err={sp.err} ok={sp.sent && `Изпратени фишове: ${sp.sent}.`} />
      {!approved && <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">Заплатите за месеца още не са одобрени. Сумите може да се променят.</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Download size={18} />Файл за банката</h2>
          <p className="mt-1 text-sm text-slate-600">Качете файла в онлайн банкирането като „масово плащане“. Ще създаде {lines.length - noIban.length} превода за общо <b>{money(total)}</b>.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={`/payroll/bankfile?p=${p}&fmt=xml`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Download size={16} />SEPA XML</a>
            <a href={`/payroll/bankfile?p=${p}&fmt=csv`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />CSV (Excel)</a>
          </div>
          {!company.iban && <p className="mt-3 flex gap-2 text-sm text-amber-800"><AlertTriangle size={16} className="shrink-0" />Попълнете IBAN на фирмата в <Link href="/settings" className="underline">Настройки</Link>, за да работи SEPA файлът.</p>}
          {noIban.length > 0 && <p className="mt-3 flex gap-2 text-sm text-amber-800"><AlertTriangle size={16} className="shrink-0" /><span>Без IBAN и затова извън файла: {noIban.map((l, i) => <span key={l.id}>{i ? ", " : ""}<Link href={`/employees/${l.id}/edit`} className="underline">{l.name}</Link></span>)}.</span></p>}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 font-medium">Служител</th><th className="font-medium">IBAN</th><th className="text-right font-medium">Сума</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{lines.map((l) => { const ib = info.get(l.id)?.iban; return <tr key={l.id}><td className="py-2 pr-3">{l.name}</td><td className="pr-3 font-mono text-xs">{ib ? `${ib}${bicFor(ib) ? ` · ${bicFor(ib)}` : ""}` : <span className="font-sans text-amber-700">няма</span>}</td><td className="text-right tabular-nums">{money(l.payable)}</td></tr>; })}</tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Mail size={18} />Фишове по имейл</h2>
          <p className="mt-1 text-sm text-slate-600">{withEmail.length} от {lines.length} служители имат имейл.{smtp ? "" : " Автоматичното изпращане не е настроено, затова всеки фиш се отваря като готово писмо във вашата поща."}</p>
          {smtp && withEmail.length > 0 && <form action={sendPayslips} className="mt-3">{hidden}<button className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><Send size={16} />Изпрати на всички ({withEmail.length})</button></form>}
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {lines.map((l) => {
              const em = info.get(l.id)?.email, s = sentMap.get(l.id);
              const mailto = em ? `mailto:${em}?subject=${encodeURIComponent(`Фиш за заплата – ${period}`)}&body=${encodeURIComponent(slipText(company.name, l.name, period, l))}` : "";
              return (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0"><b className="font-medium">{l.name}</b><span className="block truncate text-xs text-slate-500">{em ?? "няма имейл"}{s ? ` · изпратен ${shortDate(s.slice(0, 10))}` : ""}</span></span>
                  <RowMenu label={`Действия за ${l.name}`} slots={1} actions={[
                    { label: "Преглед и печат", href: `/payroll/slip?p=${p}&e=${l.id}`, icon: "print", primary: true },
                    ...(!em ? [{ label: "Добави имейл", href: `/employees/${l.id}/edit`, icon: "edit" } as RowAction]
                      : smtp ? [{ label: s ? "Изпрати отново" : "Изпрати по имейл", action: sendPayslips, fields: { year: y, month: m, employee_id: l.id }, icon: "send" } as RowAction]
                      : [{ label: "Отвори в пощата", href: mailto, icon: "mail", external: true } as RowAction]),
                    { label: "Служителят", href: `/employees/${l.id}`, icon: "view" },
                  ]} />
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <div className="mt-6">
        <Explain title="Как да включа автоматичното изпращане">
          Нужни са данните за изходящата поща на фирмата (например от Gmail, Abv или хостинга). Счетоводителят или администраторът ги записва в настройките на сървъра: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS и SMTP_FROM. Дотогава бутонът „Отвори в пощата“ подготвя писмото и вие само натискате „Изпрати“.
        </Explain>
      </div>
    </>
  );
}
