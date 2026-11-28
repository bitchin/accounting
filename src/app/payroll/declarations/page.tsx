import Link from "next/link";
import { ArrowLeft, Download, FileWarning } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import RowMenu from "@/components/RowMenu";
import { declarations } from "@/lib/declarations";
import { NOW } from "@/lib/queries";
import { db } from "@/lib/db";
import { correctionsFor } from "@/lib/payroll-ext";
import { longDate, money, monthName } from "@/lib/format";
import { payrollFiles } from "@/lib/nap-payroll-files";
import { checkPayrollFiles, type Issue } from "@/lib/nap-check";
import FileCheck from "@/components/FileCheck";

export const dynamic = "force-dynamic";

export default async function Declarations({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const d = await declarations(y, m);
  const corr = await correctionsFor(await db(), y, m);
  let check: Issue[] | null = null;
  try { const f = await payrollFiles(y, m); if (f.count) check = checkPayrollFiles(f, y, m); }
  catch (e) { check = [{ file: "обр. 1", level: "error", msg: e instanceof Error ? e.message : String(e) }]; }
  return (
    <>
      <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title={`Декларации 1 и 6 за ${monthName(m - 1)}`} subtitle={`Подават се в НАП до ${longDate(d.due)}`}
        action={<div className="flex flex-wrap gap-2"><a href={`/payroll/declarations/export?p=${p}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={18} />Изтегли (Excel)</a>
          <Link href={`/taxes/payment-order?what=payroll&y=${y}&m=${m}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Платежни към НАП</Link></div>} />
      {!d.approved && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">Заплатите за месеца още не са одобрени. Сумите са предварителни.</p>}
      <p className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">Файловете са непотвърдени спрямо официалните формати и не са готови за директно подаване. Отделната здравна основа при болничен или отпуск за дете не се попълва в декларация 1; изчислението на вноската обхваща само някои случаи. Проверете и подгответе декларациите с актуалната програма на НАП и счетоводител.</p>

      <div className="mb-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-5">
          <h2 className="font-semibold">Декларация 6: какво плащате</h2>
          <div className="mt-3 divide-y divide-slate-100 text-sm">
            {d.d6.map((r) => <div key={r.code} className="flex justify-between gap-3 py-2"><span className="text-slate-700">{r.code}</span><span className="font-medium tabular-nums">{money(r.amount)}</span></div>)}
            <div className="flex justify-between gap-3 py-2 font-semibold"><span>Общо към НАП</span><span className="tabular-nums">{money(d.total)}</span></div>
          </div>
        </Card>
        <Explain title="Какво е това">Декларация 1 казва на държавата колко е работил и получил всеки служител. Тя му носи пенсия и болнични. Декларация 6 казва колко общо плащате. И двете се подават до 25-о число на следващия месец.</Explain>
      </div>

      <h2 className="mb-3 font-semibold">Декларация 1: по служители</h2>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="text-left text-xs text-slate-500"><tr>
            {["Служител", "ЕГН", "Дни в осиг.", "Отпуск", "Болничен", "Брутно", "Осиг. доход", "Здравна основа (т. 17)*", "ДОО", "ДЗПО", "ЗО", "Данък", ""].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {d.d1.map((r) => (
              <tr key={r.egn}><td className="px-3 py-2.5 font-medium">{r.name}</td><td className="px-3 font-mono text-xs">{r.egn}</td><td className="px-3">{r.workdays}</td><td className="px-3">{r.leave}</td><td className="px-3">{r.sick}</td>
                {[r.gross, r.base].map((v, i) => <td key={i} className="px-3 text-right tabular-nums">{money(v)}</td>)}
                <td className="px-3 text-right tabular-nums">{r.healthLeaveBase == null ? "—" : money(r.healthLeaveBase)}</td>
                {[r.doo + r.tzpb, r.dzpo, r.zo, r.tax].map((v, i) => <td key={i} className="px-3 text-right tabular-nums">{money(v)}</td>)}
                <td className="px-3"><RowMenu label={`Действия за ${r.name}`} actions={[
                  { label: "Фиш за заплата", href: `/payroll/slip?p=${p}&e=${r.id}`, icon: "wallet" },
                  { label: "Заплатата за месеца", href: `/payroll?p=${p}&open=${r.id}`, icon: "view" },
                  { label: "Служителят", href: `/employees/${r.id}`, icon: "view" },
                  { label: "Редактирай (ЕГН, НКПД)", href: `/employees/${r.id}/edit`, icon: "edit" },
                ]} /></td></tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="mt-2 text-xs text-amber-800">* Ориентировъчна основа за поддържаните случаи по трудов договор през 2026 г. Тире означава, че няма налична изчислена стойност. Данните не се записват в текстовия файл за НАП; проверете ги и ги въведете в програмата на НАП.</p>
      {corr.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="font-semibold">Корекция на Декларация 1 за {monthName(m - 1)}</h2>
          <p className="mt-1 text-sm text-slate-600">По-късно са изплатени {corr.length} {corr.length === 1 ? "начисление" : "начисления"} за този месец. Подайте отново Декларация 1 за засегнатите служители като корекция, с общите суми за месеца. Вноските по тях са включени в Декларация 6 за месеца на изплащане.</p>
          <a href={`/payroll/declarations/files?p=${p}&f=d1c`} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Декларация обр. 1, корекция</a>
          <p className="mt-2 text-xs text-slate-500">Кодът за корекция и попълването на данъка не са сверени с официалната спецификация. Проверете файла с програмата на НАП.</p>
        </Card>
      )}
      <div className="mt-6 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-100">
        <FileWarning size={18} className="mt-0.5 shrink-0" />
        <div>
          <p className="font-semibold">Файлове за НАП</p>
          <p className="mt-1">Файловете са помощни и не са официално валидирани. Проверете данните с програмата на НАП преди подаване.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`/payroll/declarations/files?p=${p}&f=d1`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 font-semibold ring-1 ring-amber-200 hover:bg-amber-100/50"><Download size={16} />Декларация обр. 1 (EMPL2021.TXT)</a>
            <a href={`/payroll/declarations/files?p=${p}&f=d6`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 font-semibold ring-1 ring-amber-200 hover:bg-amber-100/50"><Download size={16} />Декларация обр. 6 (NRA62007.TXT)</a>
          </div>
          {check && <FileCheck issues={check} what="двата файла" />}
          <p className="mt-2 text-xs">Преди първото подаване проверете файловете и с безплатната програма на НАП за декларации обр. 1 и 6. Кодовете по НКПД и КИД се взимат от данните на служителите и фирмата. Форматът е сверен с публични описания, не с официалната спецификация.</p>
        </div>
      </div>
    </>
  );
}
