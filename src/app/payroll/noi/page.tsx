import Link from "next/link";
import { ArrowLeft, Download, ExternalLink, FileWarning } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { pril9Problems, pril9Rows } from "@/lib/noi-pril9";
import { markNoiSent, saveSickIssueDate } from "@/lib/hr-actions";
import DateInput from "@/components/DateInput";
import { db } from "@/lib/db";
import { napCodes } from "@/lib/nap-codes";
import { NOW } from "@/lib/queries";
import { longDate, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const nextTenth = (d: string) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10); };

export default async function Pril9({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  const id = Number(sp.id) || undefined;
  const d = await pril9Rows(id);
  const nc = await napCodes(await db());
  const problems = pril9Problems(d, nc.noi_ro ?? 0);
  const q = id ? `?id=${id}` : "";
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/payroll" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
        <PrintButton />
      </div>
      <PageHeader title="Болнични към НОИ (Приложение 9)" subtitle="Данните, които фирмата подава в НОИ, за да изплати НОИ обезщетението" />
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <a href={`/payroll/noi/file${q}${q ? "&" : "?"}f=csv`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Таблица (CSV)</a>
        <a href={`/payroll/noi/file${q}${q ? "&" : "?"}f=xml`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />XML за НОИ</a>
        <a href="https://ebenefits.nssi.bg" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-emerald-700 hover:underline">Портал на НОИ<ExternalLink size={14} /></a>
      </div>
      {d.rows.length > 0 && problems.length > 0 && <div className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100 print:hidden"><p className="font-semibold">Преди да изтеглите XML за НОИ, оправете:</p><ul className="mt-1 list-disc pl-5">{problems.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      {d.rows.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма болнични за подаване. Всички са отбелязани като подадени.</Card>}
      <div className="space-y-4">
        {d.rows.map((r) => (
          <Card key={r.leaveId} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-semibold">{r.name}</p><p className="text-sm text-slate-500">Болничен {r.sheetNo || "без номер"} · {shortDate(r.from)} – {shortDate(r.to)} · срок до {longDate(nextTenth(r.to))}</p></div>
              {r.noiSent ? <span className="text-sm font-medium text-emerald-700">Подадено на {shortDate(r.noiSent)}</span>
                : <form action={markNoiSent} className="print:hidden"><input type="hidden" name="id" value={r.leaveId} /><input type="hidden" name="employee_id" value={r.employeeId} /><input type="hidden" name="date" value={NOW.date} /><input type="hidden" name="return" value={`/payroll/noi?id=${r.leaveId}`} /><button className="h-10 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Отбележи като подадено</button></form>}
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {([
                ["Осигурител", `${d.company.name}, ЕИК ${d.company.eik}`], ["ЕГН", r.egn], ["Причина", r.reason], ["Работни дни в периода", String(r.workdays)],
                ["За сметка на работодателя", `${r.employerDays} дни`], ["За сметка на НОИ", `${r.noiDays} дни`], ["Работно време", `${r.hours} ч. дневно`],
                ["IBAN за обезщетението", r.iban || "не е въведен"], ["Ориентировъчен стаж", `${Math.floor(r.seniorityMonths / 12)} г. и ${r.seniorityMonths % 12} мес.`],
              ] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
            </dl>
            <form action={saveSickIssueDate} className="mt-3 flex flex-wrap items-end gap-2 print:hidden">
              <input type="hidden" name="id" value={r.leaveId} />
              <label className="text-sm">Дата на издаване на болничния<DateInput name="sheet_issued_on" defaultValue={r.sheetIssuedOn ?? ""} className="mt-1 h-10 rounded-lg border border-slate-300 px-3" /></label>
              <label className="text-sm">Входящ № при фирмата<input name="inbound_no" defaultValue={r.inboundNo} maxLength={15} className="mt-1 h-10 w-32 rounded-lg border border-slate-300 px-3" /></label>
              <label className="text-sm">Дата на представяне при фирмата<DateInput name="inbound_on" defaultValue={r.inboundOn ?? ""} className="mt-1 h-10 rounded-lg border border-slate-300 px-3" /></label>
              <button className="h-10 rounded-lg bg-slate-100 px-3 text-sm font-semibold">Запази</button>
            </form>
            {!r.sheetIssuedOn && <p className="mt-2 text-sm text-amber-800">Датата на издаване липсва и е необходима по XML схемата на НОИ.</p>}
            {r.seniorityMonths < 6 && <p className="mt-3 text-sm text-amber-800">Проверете осигурителния стаж за общо заболяване и майчинство и приложимите изключения. Показаният ориентировъчен стаж не доказва право на обезщетение.</p>}
          </Card>
        ))}
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Explain title="Как се подава">Приложение 9 се подава в НОИ до 10-о число на месеца след болничния: онлайн с електронен подпис в портала на НОИ или на хартия в териториалното поделение. Данните са изброени по-горе.</Explain>
        <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100"><FileWarning size={18} className="mt-0.5 shrink-0" /><p>Дните са ориентировъчни и не отчитат всички условия за право на обезщетение и индивидуални работни графици. Проверете ги преди подаване. XML файлът е по официалната схема на НОИ, но още не е приет от тях: проверете го в „Проверка на файл“ на портала преди да го подадете.</p></div>
      </div>
    </>
  );
}
