"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Pencil, Save } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import DocText from "@/components/DocText";
import PrintButton from "@/components/PrintButton";
import { input } from "@/lib/styles";
import { fillTemplate, freeFields, usesEmployee, type TplContext } from "@/lib/templates";
import { saveGenerated } from "@/lib/template-actions";
import DateInput from "@/components/DateInput";
import { Go } from "@/components/LinkedText";

type Emp = NonNullable<TplContext["employee"]> & { id: number };
const long = (label: string) => /задължения|качества|текст|констатации|решения|какво|права|отговорности|заключение/i.test(label);

export default function FillClient({ template, company, employees, today, preselect, saved }: {
  template: { id: number; name: string; body: string }; company: TplContext["company"]; employees: Emp[]; today: string; preselect?: string; saved?: boolean;
}) {
  const needEmp = usesEmployee(template.body);
  const fields = useMemo(() => freeFields(template.body), [template.body]);
  const [emp, setEmp] = useState(employees.some((e) => String(e.id) === preselect) ? preselect! : String(employees[0]?.id ?? ""));
  const [date, setDate] = useState(today);
  const [city, setCity] = useState("");
  const [free, setFree] = useState<Record<string, string>>({});
  const employee = needEmp ? employees.find((e) => String(e.id) === emp) ?? null : null;
  const text = fillTemplate(template.body, { company, employee, date, city }, free);
  const empty = fields.filter((f) => !free[f]?.trim()).length;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/documents" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Документи</Link>
        <div className="flex flex-wrap gap-2">
          <Link href={`/documents/${template.id}/edit`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Pencil size={16} />Шаблон</Link>
          <PrintButton files={false} />
        </div>
      </div>
      <div className="print:hidden">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">{template.name}</h1>
        <p className="mb-4 text-sm text-slate-500">Попълнете полетата отляво. Документът вдясно се обновява веднага. Празните полета се печатат с точки за ръчно попълване. За PDF или Word натиснете „Запази в архива“ и ги изтеглете от запазения документ.</p>
        <Notice ok={saved && "Шаблонът е запазен."} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_1fr] [&>*]:min-w-0">
        <Card className="space-y-4 self-start p-5 print:hidden lg:sticky lg:top-8">
          {needEmp && (
            <div><label className="mb-1.5 block text-sm font-medium">Служител</label>
              {employees.length ? <select className={input} value={emp} onChange={(e) => setEmp(e.target.value)}>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
                : <p className="text-sm text-amber-700">Няма служители. Добавете служител или попълнете данните ръчно след печат.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1.5 block text-sm font-medium">Дата</label><DateInput className={input} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Град</label><input className={input} value={city} onChange={(e) => setCity(e.target.value)} placeholder="от адреса" /></div>
          </div>
          {fields.map((f) => (
            <div key={f}><label className="mb-1.5 block text-sm font-medium">{f}</label>
              {long(f) ? <textarea rows={3} className={input + " h-auto py-2.5"} value={free[f] ?? ""} onChange={(e) => setFree({ ...free, [f]: e.target.value })} />
                : <input className={input} value={free[f] ?? ""} onChange={(e) => setFree({ ...free, [f]: e.target.value })} />}
            </div>
          ))}
          {fields.length > 0 && <p className="text-xs text-slate-500">{empty ? `Непопълнени полета: ${empty}` : "Всички полета са попълнени."}</p>}
          <form action={saveGenerated} className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <input type="hidden" name="template_id" value={template.id} />
            <input type="hidden" name="name" value={`${template.name}${employee ? ` – ${employee.name}` : ""}`} />
            <input type="hidden" name="employee_id" value={employee?.id ?? ""} />
            <input type="hidden" name="body" value={text} />
            <button className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Save size={16} />Запази в архива</button>
          </form>
          <p className="text-xs text-slate-500">Запазеният документ се вижда в „<Go href="/documents">Попълнени</Go>“{employee ? " и в картона на служителя" : ""} и може да се отпечата отново.</p>
        </Card>
        <article className="print-sheet rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-12"><DocText text={text} /></article>
      </div>
    </>
  );
}
