import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import PrintButton from "@/components/PrintButton";
import { getCompany, getEmployee, payrollMonth } from "@/lib/queries";
import { money, monthName } from "@/lib/format";
import { slipRows } from "@/lib/payslip";
import Letterhead from "@/components/Letterhead";

export const dynamic = "force-dynamic";

export default async function Slip({ searchParams }: { searchParams: Promise<{ p?: string; e?: string }> }) {
  const sp = await searchParams;
  const company = await getCompany();
  const [y, m] = (sp.p ?? "").split("-").map(Number);
  const id = Number(sp.e);
  if (!y || !m || !id) notFound();
  const [{ lines, approved }, e] = await Promise.all([payrollMonth(y, m), getEmployee(id)]);
  const l = lines.find((x) => x.id === id);
  if (!l || !e) notFound();
  const rows = slipRows(l);
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/payroll?p=${sp.p}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6 ring-1 ring-slate-200 print:ring-0 md:p-10">
        <Letterhead />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Фиш за работна заплата</p><h1 className="text-xl font-semibold">{monthName(m - 1)} {y}</h1></div>
          <div className="lh-hide text-right text-sm"><p className="font-semibold">{company.name}</p><p className="text-slate-500">ЕИК {company.eik}</p></div>
        </div>
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 py-4 text-sm">
          <div><p className="text-xs text-slate-500">Служител</p><p className="font-medium">{e.name}</p></div>
          <div><p className="text-xs text-slate-500">ЕГН</p><p className="font-medium">{e.egn.slice(0, 6)}••••</p></div>
          <div><p className="text-xs text-slate-500">Длъжност</p><p className="font-medium">{e.role}</p></div>
          <div><p className="text-xs text-slate-500">Работни дни / отработени</p><p className="font-medium">{l.workdays} / {l.worked}</p></div>
          {(l.paidLeave > 0 || l.sick > 0 || l.unpaid > 0) && <div className="col-span-2"><p className="text-xs text-slate-500">Отсъствия</p><p className="font-medium">{l.note}</p></div>}
        </div>
        <table className="mt-2 w-full text-sm">
          <tbody>
            {rows.map(([label, v, strong], i) => (
              <tr key={i} className={strong ? "border-t border-slate-200 font-semibold" : ""}>
                <td className="py-2">{label}</td><td className="py-2 text-right tabular-nums">{v < 0 ? "−" : ""}{money(Math.abs(v))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 text-xs text-slate-500">Осигурителен доход: {money(l.base)}. Осигуровки за сметка на работодателя: {money(l.erTotal)}.{approved ? "" : " Заплатите за месеца още не са одобрени, сумите може да се променят."}</p>
      </div>
    </>
  );
}
