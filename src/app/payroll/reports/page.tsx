import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { getCompany, listEmployees, payrollMonth, NOW } from "@/lib/queries";
import { serviceLength, sickJournal, yearLines } from "@/lib/payroll-reports";
import { longDate, money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";
import MonthInput from "@/components/MonthInput";

export const dynamic = "force-dynamic";

const REPORTS = [
  ["vedomost", "Разчетно-платежна ведомост"], ["recap", "Рекапитулация"], ["sick", "Дневник на болничните"], ["leave", "Оставащ отпуск"],
  ["up2", "УП-2 (осигурителен доход)"], ["up3", "УП-3 (трудов стаж)"], ["note", "Служебна бележка за доходи (чл. 45 ЗДДФЛ)"],
] as const;
type R = (typeof REPORTS)[number][0];

export default async function Reports({ searchParams }: { searchParams: Promise<{ r?: string; p?: string; e?: string; y?: string }> }) {
  const sp = await searchParams;
  const r = (REPORTS.some(([k]) => k === sp.r) ? sp.r : "vedomost") as R;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const year = Number(sp.y) || y;
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const [company, emps] = await Promise.all([getCompany(), listEmployees()]);
  const emp = emps.find((e) => e.id === Number(sp.e)) ?? emps[0];
  const needsEmp = r === "up2" || r === "up3" || r === "note";
  const needsMonth = r === "vedomost" || r === "recap";
  const title = REPORTS.find(([k]) => k === r)![1];
  return (
    <>
      <div className="print:hidden">
        <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
        <PageHeader title="Справки за заплатите" subtitle="Изберете справка, период и служител. Всяка се печата или запазва като PDF." action={<PrintButton word={false} />} />
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
          {REPORTS.map(([k, l]) => (
            <Link key={k} href={`/payroll/reports?r=${k}&p=${p}&y=${year}${emp ? `&e=${emp.id}` : ""}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", k === r ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{l}</Link>
          ))}
        </div>
        <form className="mb-6 flex flex-wrap items-end gap-3">
          <input type="hidden" name="r" value={r} />
          {needsMonth && <label className="text-sm">Месец<MonthInput name="p" defaultValue={p} className={input + " mt-1"} /></label>}
          {!needsMonth && r !== "up3" && <label className="text-sm">Година<input type="number" name="y" defaultValue={year} className={input + " mt-1 w-28"} /></label>}
          {needsEmp && <label className="text-sm">Служител<select name="e" defaultValue={emp?.id} className={input + " mt-1"}>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
          <button className="h-12 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи</button>
        </form>
      </div>

      <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 print:p-0 print:ring-0 md:p-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">{company.name} · ЕИК {company.eik}</p><h1 className="text-lg font-semibold">{title}</h1></div>
          <p className="text-sm text-slate-500">{needsMonth ? `${monthName(m - 1)} ${y}` : r === "up3" ? `към ${longDate(NOW.date)}` : `${year} г.`}</p>
        </div>
        {r === "vedomost" && <Vedomost y={y} m={m} />}
        {r === "recap" && <Recap y={y} m={m} />}
        {r === "sick" && <Sick y={year} />}
        {r === "leave" && <Leave emps={emps} />}
        {r === "up2" && emp && <Up2 y={year} empId={emp.id} name={emp.name} egn={emp.egn} />}
        {r === "up3" && emp && <Up3 e={emp} company={company.name} />}
        {r === "note" && emp && <Note y={year} empId={emp.id} name={emp.name} egn={emp.egn} company={company.name} />}
        {needsEmp && !emp && <p className="text-sm text-slate-500">Няма служители.</p>}
      </div>
    </>
  );
}

const T = ({ head, rows, foot }: { head: string[]; rows: (string | number)[][]; foot?: (string | number)[] }) => (
  <div className="overflow-x-auto">
    <table className="w-full whitespace-nowrap text-sm tabular-nums [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5">
      <thead><tr className="text-left text-xs text-slate-500">{head.map((h, i) => <th key={i} className={cx("font-medium", i > 0 && "text-right")}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 0 ? "text-right" : ""}>{typeof c === "number" ? money(c) : c}</td>)}</tr>)}</tbody>
      {foot && <tfoot><tr className="border-t border-slate-300 font-semibold">{foot.map((c, j) => <td key={j} className={j > 0 ? "text-right" : ""}>{typeof c === "number" ? money(c) : c}</td>)}</tr></tfoot>}
    </table>
  </div>
);

async function Vedomost({ y, m }: { y: number; m: number }) {
  const { lines, approved } = await payrollMonth(y, m);
  const S = (k: "contract" | "classAmt" | "bonus" | "gross" | "empTotal" | "tax" | "sickEmployer" | "deductions" | "advance" | "payable") => lines.reduce((t, l) => t + l[k], 0);
  return <>
    {!approved && <p className="mb-3 text-sm text-amber-700 print:hidden">Месецът още не е одобрен. Сумите може да се променят.</p>}
    <T head={["Служител", "Дни", "Заплата", "Класа", "Бонуси", "Бруто", "Осигуровки", "Данък", "Болничен", "Удръжки", "Аванс", "За получаване", "Подпис"]}
      rows={lines.map((l) => [l.name, `${l.worked + l.paidLeave}/${l.workdays}`, l.contract, l.classAmt, l.bonus, l.gross, l.empTotal, l.tax, l.sickEmployer, l.deductions, l.advance, l.payable, ""])}
      foot={["Общо", "", S("contract"), S("classAmt"), S("bonus"), S("gross"), S("empTotal"), S("tax"), S("sickEmployer"), S("deductions"), S("advance"), S("payable"), ""]} />
  </>;
}

async function Recap({ y, m }: { y: number; m: number }) {
  const { lines } = await payrollMonth(y, m);
  const S = (k: keyof (typeof lines)[number]) => lines.reduce((t, l) => t + (l[k] as number), 0);
  const rows: [string, string, number][] = [
    ["Начислени заплати (бруто)", "604 / 421", S("gross")],
    ["Болнични за сметка на работодателя", "604 / 421", S("sickEmployer")],
    ["ДОО за сметка на служителите", "421 / 4611", S("empDoo")],
    ["ДЗПО за сметка на служителите", "421 / 4613", S("empDzpo")],
    ["ЗО за сметка на служителите", "421 / 4612", S("empZo")],
    ["Данък общ доход", "421 / 4542", S("tax")],
    ["ДОО и ТЗПБ за сметка на работодателя", "605 / 4611", S("erDoo") + S("erTzpb")],
    ["ДЗПО за сметка на работодателя", "605 / 4613", S("erDzpo")],
    ["ЗО за сметка на работодателя", "605 / 4612", S("erZo")],
    ["Удръжки за трети лица", "421 / 498", S("deductions")],
    ["Аванси", "421 / 503", S("advance")],
    ["За изплащане", "421 / 503", S("payable")],
  ];
  return <T head={["Вид", "Сметки Дт / Кт", "Сума"]} rows={rows.map(([a, b, c]) => [a, b, c])} foot={["Общ разход за фирмата", "", S("cost")]} />;
}

async function Sick({ y }: { y: number }) {
  const rows = await sickJournal(y);
  if (!rows.length) return <p className="text-sm text-slate-500">Няма болнични през {y} г.</p>;
  return <T head={["Служител", "№ болничен лист", "Причина", "От", "До", "Работни дни", "От фирмата", "От НОИ"]}
    rows={rows.map((r) => [r.name, r.sheet_no ?? "—", r.sick_reason ?? "общо заболяване", r.date_from.split("-").reverse().join("."), r.date_to.split("-").reverse().join("."), String(r.days), String(r.employer), String(r.noi)])} />;
}

function Leave({ emps }: { emps: Awaited<ReturnType<typeof listEmployees>> }) {
  return <T head={["Служител", "Полагаем за годината", "Използван", "Остава"]} rows={emps.filter((e) => !e.end_date || e.end_date >= NOW.date).map((e) => [e.name, `${e.leave_per_year} дни`, `${e.used} дни`, `${e.leave_per_year - e.used} дни`])} />;
}

async function Up2({ y, empId, name, egn }: { y: number; empId: number; name: string; egn: string }) {
  const months = await yearLines(y);
  const rows = months.map((x) => ({ m: x.month, l: x.lines.find((l) => l.id === empId) })).filter((x) => x.l);
  return <>
    <p className="mb-3 text-sm">Удостоверява се, че <b>{name}</b>, ЕГН {egn}, е получил(а) следния осигурителен доход през {y} г.:</p>
    <T head={["Месец", "Осигурени дни", "Болнични дни", "Брутно възнаграждение", "Осигурителен доход"]} rows={rows.map(({ m, l }) => [monthName(m - 1), String(l!.worked + l!.paidLeave), String(l!.sick), l!.gross, l!.base])}
      foot={["Общо", String(rows.reduce((t, x) => t + x.l!.worked + x.l!.paidLeave, 0)), String(rows.reduce((t, x) => t + x.l!.sick, 0)), rows.reduce((t, x) => t + x.l!.gross, 0), rows.reduce((t, x) => t + x.l!.base, 0)]} />
    <Sign />
  </>;
}

function Up3({ e, company }: { e: Awaited<ReturnType<typeof listEmployees>>[number]; company: string }) {
  const end = e.end_date && e.end_date < NOW.date ? e.end_date : NOW.date;
  const s = serviceLength(e.start_date, end);
  return <>
    <p className="text-sm leading-relaxed">Удостоверява се, че <b>{e.name}</b>, ЕГН {e.egn}, е работил(а) в {company} на длъжност „{e.role}“ от {longDate(e.start_date)} до {e.end_date && e.end_date < NOW.date ? longDate(e.end_date) : "момента"}, на пълно работно време ({e.hours} часа дневно).</p>
    <p className="mt-3 text-sm">Общо трудов стаж в предприятието: <b>{s.y} г., {s.m} м., {s.d} д.</b> Неплатеният отпуск над 30 дни в годината не се зачита за стаж и трябва да се провери ръчно.</p>
    <Sign />
  </>;
}

async function Note({ y, empId, name, egn, company }: { y: number; empId: number; name: string; egn: string; company: string }) {
  const months = await yearLines(y);
  const L = months.filter((x) => x.approved).flatMap((x) => x.lines.filter((l) => l.id === empId));
  const gross = L.reduce((t, l) => t + l.gross - (l.notTaxable ?? 0), 0), ins = L.reduce((t, l) => t + l.empTotal, 0), tax = L.reduce((t, l) => t + l.tax, 0);
  return <>
    <p className="text-sm leading-relaxed">{company} удостоверява, че през {y} г. е изплатил(а) на <b>{name}</b>, ЕГН {egn}, доходи от трудови правоотношения, както следва:</p>
    <div className="mt-3"><T head={["Показател", "Сума"]} rows={[["Облагаем доход (бруто)", gross], ["Задължителни осигурителни вноски за сметка на лицето", ins], ["Данъчна основа", gross - ins], ["Удържан и внесен данък", tax]]} /></div>
    <p className="mt-3 text-xs text-slate-500">Включени са само одобрените месеци ({L.length}). Бележката се издава при поискване до 31 януари на следващата година.</p>
    <Sign />
  </>;
}

const Sign = () => <div className="mt-12 grid grid-cols-2 gap-8 text-sm"><p className="border-t border-slate-300 pt-2">Дата: {longDate(NOW.date)}</p><p className="border-t border-slate-300 pt-2">Управител / Гл. счетоводител</p></div>;
