import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu from "@/components/RowMenu";
import PrintButton from "@/components/PrintButton";
import { db } from "@/lib/db";
import { empExtra, positions, type Position } from "@/lib/payroll-ext";
import { assignPositions, deletePosition, savePosition } from "@/lib/payroll-ext-actions";
import { getCompany, listEmployees, NOW } from "@/lib/queries";
import { CONTRACT_TYPES, type ContractType } from "@/lib/payroll";
import { longDate, money } from "@/lib/format";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

const eur = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const num = (n: number) => String(n).replace(".", ",");

function PosForm({ x }: { x?: Position }) {
  return (
    <form action={savePosition} className="grid grid-cols-2 gap-2 sm:grid-cols-6">
      {x && <input type="hidden" name="id" value={x.id} />}
      <input name="name" required defaultValue={x?.name} placeholder="Длъжност" aria-label="Длъжност" className={input + " col-span-2"} />
      <input name="nkpd" defaultValue={x?.nkpd ?? ""} placeholder="НКПД" aria-label="Код по НКПД" inputMode="numeric" className={input} />
      <input name="dept" defaultValue={x?.dept ?? ""} placeholder="Отдел" aria-label="Отдел" className={input} />
      <input name="units" defaultValue={x ? num(x.units) : "1"} placeholder="Бройки" aria-label="Щатни бройки" inputMode="decimal" className={input} />
      <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-1 sm:grid-cols-1">
        <input name="salary_min" defaultValue={eur(x?.salary_min ?? 0)} placeholder="Заплата от €" aria-label="Заплата от" inputMode="decimal" className={input} />
        <input name="salary_max" defaultValue={eur(x?.salary_max ?? 0)} placeholder="до €" aria-label="Заплата до" inputMode="decimal" className={input} />
      </div>
      <button className="col-span-2 h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-6 sm:w-auto sm:justify-self-start">{x ? "Запази" : "Добави длъжност"}</button>
    </form>
  );
}

export default async function Staff({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const [pos, emps, ex, company] = await Promise.all([positions(pg), listEmployees(), empExtra(pg), getCompany()]);
  const active = emps.filter((e) => !e.end_date || e.end_date >= NOW.date);
  const filled = (id: number) => active.filter((e) => ex.get(e.id)?.position_id === id);
  const totalUnits = pos.reduce((t, x) => t + x.units, 0);
  const unlinked = active.filter((e) => !ex.get(e.id)?.position_id);
  return (
    <>
      <div className="print:hidden">
        <Link href="/payroll" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
        <PageHeader title="Щатно разписание" subtitle="Длъжностите във фирмата, бройките, кодовете по НКПД и заплатите" action={<PrintButton />} />
        <Notice err={sp.err} ok={sp.saved && "Запазено."} />
      </div>

      <div className="mb-6 rounded-2xl bg-white p-5 ring-1 ring-slate-200 print:p-0 print:ring-0 md:p-8">
        <div className="mb-4 border-b border-slate-200 pb-3">
          <p className="text-sm text-slate-500">{company.name}</p>
          <h2 className="text-lg font-semibold">Щатно разписание към {longDate(NOW.date)}</h2>
        </div>
        {pos.length === 0 ? <p className="text-sm text-slate-500">Още няма длъжности. Добавете ги по-долу.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-slate-500"><tr>{["№", "Отдел", "Длъжност", "Код по НКПД", "Щатни бройки", "Заети", "Основна заплата"].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {pos.map((x, i) => (
                  <tr key={x.id}><td className="py-2 pr-3">{i + 1}</td><td className="pr-3">{x.dept ?? ""}</td><td className="pr-3 font-medium">{x.name}</td><td className="pr-3 font-mono text-xs">{x.nkpd ?? ""}</td>
                    <td className="pr-3 text-right tabular-nums">{num(x.units)}</td><td className="pr-3 text-right tabular-nums">{filled(x.id).length}</td>
                    <td className="text-right tabular-nums">{x.salary_min === x.salary_max ? money(x.salary_min) : `${money(x.salary_min)} – ${money(x.salary_max)}`}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t border-slate-300 font-semibold"><td className="py-2" colSpan={4}>Общо</td><td className="pr-3 text-right tabular-nums">{num(totalUnits)}</td><td className="pr-3 text-right tabular-nums">{active.length - unlinked.length}</td><td /></tr></tfoot>
            </table>
          </div>
        )}
        <div className="mt-12 hidden grid-cols-2 gap-8 text-sm print:grid"><p className="border-t border-slate-300 pt-2">Утвърдил: {company.manager}</p><p className="border-t border-slate-300 pt-2">Съставил</p></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0 print:hidden">
        <div className="space-y-6">
          <Card className="p-5"><h2 className="mb-3 font-semibold">Нова длъжност</h2><PosForm /></Card>
          {pos.length > 0 && (
            <Card className="divide-y divide-slate-100">
              {pos.map((x) => (
                <div key={x.id} className="relative">
                <div className="absolute right-3 top-3 z-10">
                  <RowMenu label={`Действия за ${x.name}`} actions={[
                    ...filled(x.id).map((e) => ({ label: e.name, href: `/employees/${e.id}`, icon: "view" as const })),
                    { label: "Назначи служител", href: "/employees/new", icon: "debit" },
                    { label: "Изтрий длъжността", action: deletePosition, fields: { id: x.id }, danger: true, confirm: "Служителите на тази длъжност остават без връзка с щата." },
                  ]} />
                </div>
                <details>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 pr-16"><span className="font-medium">{x.name}</span><span className="text-xs text-slate-500">{filled(x.id).map((e) => e.name).join(", ") || "незаета"}</span></summary>
                  <div className="space-y-3 px-4 pb-4"><PosForm x={x} /><p className="text-xs text-slate-500">Натиснете името, за да промените длъжността.</p></div>
                </details>
                </div>
              ))}
            </Card>
          )}
          {pos.length > 0 && active.length > 0 && (
            <Card className="p-5">
              <h2 className="font-semibold">Кой на коя длъжност е</h2>
              <form action={assignPositions} className="mt-3 space-y-2">
                {active.map((e) => (
                  <label key={e.id} className="grid gap-1 text-sm sm:grid-cols-[1fr_260px] sm:items-center">
                    <span><b className="font-medium">{e.name}</b> <span className="text-slate-500">· {e.role} · {CONTRACT_TYPES[(ex.get(e.id)?.contract_type ?? "labour") as ContractType]}</span></span>
                    <select name={`pos_${e.id}`} defaultValue={ex.get(e.id)?.position_id ?? ""} className={input}><option value="">— без длъжност от щата —</option>{pos.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  </label>
                ))}
                <button className="mt-2 h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази</button>
              </form>
            </Card>
          )}
        </div>
        <Explain title="За какво е">
          Щатното разписание показва колко души на каква длъжност може да има фирмата и в какви граници е заплатата. Утвърждава се от управителя. Ако служител няма код по НКПД, при свързване с длъжност той се копира от щата.
        </Explain>
      </div>
    </>
  );
}
