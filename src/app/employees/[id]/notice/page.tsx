import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ExternalLink } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { getCompany, getEmployee, NOW } from "@/lib/queries";
import { longDate, money } from "@/lib/format";
import { input } from "@/lib/styles";
import { markNotified } from "@/lib/hr-actions";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);

export default async function Notice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string }> }) {
  const company = await getCompany();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const e = await getEmployee(Number(id));
  if (!e) notFound();
  const end = sp.kind === "end" && !!e.end_date;
  const submitted = end ? e.end_notified_at : e.notified_at;
  const deadline = end ? addDays(e.end_date!, 7) : addDays(e.start_date, -1);
  const rows: [string, string][] = [
    ["Работодател", `${company.name}, ЕИК ${company.eik}`],
    ["Служител", e.name],
    ["ЕГН", e.egn],
    ...(end ? [
      ["Дата на прекратяване", longDate(e.end_date!)],
      ["Основание", `чл. ${e.end_reason ?? "—"} от КТ`],
    ] as [string, string][] : [
      ["Вид договор", "Проверете по подписания договор"],
      ["Дата на сключване", "Проверете по подписания договор"],
      ["Начало на работа", longDate(e.start_date)],
      ["Длъжност", `${e.role} (кодът по НКПД се избира в портала)`],
      ["Основна заплата", money(e.gross)],
      ["Работно време", `${e.hours} часа дневно`],
    ] as [string, string][]),
  ];
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/employees/${e.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{e.name}</Link>
        <PrintButton />
      </div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight md:text-3xl">{end ? "Прекратяване: електронен трудов запис" : "Електронен трудов запис (бивше уведомление по чл. 62)"}</h1>
      <p className="mb-6 text-sm text-slate-500">Подава се в НАП {end ? "до 7 дни след прекратяването" : "преди служителят да започне работа"}. Срок: <b>{longDate(deadline)}</b>.</p>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="divide-y divide-slate-100">
          {rows.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span className="text-slate-500">{k}</span><span className="font-medium">{v}</span></div>)}
        </Card>
        <div className="space-y-4 print:hidden">
          <Card className="p-5">
            {submitted ? (
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><CheckCircle2 size={18} />Подадено на {longDate(submitted)}</p>
            ) : (
              <form action={markNotified} className="space-y-3">
                <input type="hidden" name="id" value={e.id} /><input type="hidden" name="kind" value={end ? "end" : "start"} />
                <label className="block text-sm">Дата на подаване<DateInput name="date" defaultValue={NOW.date} className={input + " mt-1"} /></label>
                <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Отбележи като подадено</button>
              </form>
            )}
          </Card>
          <Explain title="Как се подава">
            Електронните трудови записи се подават в портала на НАП или с програмата на НАП. Сверете всички данни с подписания договор и документите за служителя преди подаване.
          </Explain>
          <Card className="p-5">
            <p className="text-sm font-semibold">Файл за НАП</p>
            {end ? <p className="mt-1 text-sm text-amber-800">ЕТЗ за прекратяване още не се генерира. Използвайте портала или програмата на НАП.</p> : <>
              <p className="mt-1 text-sm text-amber-800">Изготвя се чернова за сключване на трудов договор. Попълнете и сверете данните с договора и актуалните номенклатури; проверете файла с програмата на НАП преди подаване.</p>
              <form action={`/employees/${e.id}/etz`} method="post" className="mt-3 space-y-2">
                {[["first", "Име", ""], ["middle", "Презиме (ако има)", ""], ["last", "Фамилия", ""], ["contract_type", "Код основание на договора (3 цифри)", ""], ["nkpd", "НКПД (8 цифри)", ""], ["kid", "КИД (4 цифри)", ""], ["ekatte", "ЕКАТТЕ (5 цифри)", ""], ["hours_code", "Код за работно време", ""], ["hours", "Работни часове", String(e.hours)], ["leave", "Уговорен годишен отпуск, дни", String(e.leave_per_year)], ["salary", "Основна заплата, евро", (e.gross / 100).toFixed(2)]].map(([name, label, value]) => <label key={name} className="block text-xs">{label}<input name={name} defaultValue={value} required={name !== "middle"} className={input + " mt-1"} /></label>)}
                <label className="block text-xs">Дата на сключване<DateInput name="contract_date" required className={input + " mt-1"} /></label>
                <label className="block text-xs">Начало на изпълнение<DateInput name="start_date" required defaultValue={e.start_date} className={input + " mt-1"} /></label>
                <button className="h-10 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200">Изтегли чернова (XML)</button>
              </form>
            </>}
          </Card>
          <a href="https://portal.nra.bg" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline">Портал на НАП<ExternalLink size={14} /></a>
        </div>
      </div>
    </>
  );
}
