import Link from "next/link";
import { Download, FileCode2 } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import { db } from "@/lib/db";
import { buildSaft } from "@/lib/saft";
import { checkSaft } from "@/lib/saft-check";
import FileCheck from "@/components/FileCheck";
import { NOW } from "@/lib/queries";
import { money, monthName } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Saft({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { const d = new Date(Date.UTC(NOW.year, NOW.month - 2, 1)); y = d.getUTCFullYear(); m = d.getUTCMonth() + 1; }
  const from = `${y}-${String(m).padStart(2, "0")}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const { xml, stats } = await buildSaft(await db(), { from, to });
  const issues = checkSaft(xml);
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(NOW.year, NOW.month - 1 - i, 1)); return [d.getUTCFullYear(), d.getUTCMonth() + 1] as const; });
  const balanced = stats.totalDr === stats.totalCr;
  return (
    <>
      <PageHeader title="SAF-T (одиторски файл)" subtitle="Стандартен одиторски файл за НАП с цялото счетоводство за месеца" />
      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {months.map(([yy, mm]) => { const k = `${yy}-${String(mm).padStart(2, "0")}`; return <Link key={k} href={`/saft?p=${k}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", yy === y && mm === m ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{monthName(mm - 1)} {yy}</Link>; })}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><FileCode2 size={18} />{monthName(m - 1)} {y}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[["Сметки", stats.accounts], ["Счетоводни записи", stats.entries], ["Продажби", stats.sales], ["Покупки", stats.purchases], ["Плащания", stats.payments], ["Клиенти", stats.customers], ["Доставчици", stats.suppliers]].map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
            <div><dt className="text-xs text-slate-500">Дебит = кредит</dt><dd className={cx("font-semibold", balanced ? "text-emerald-700" : "text-rose-700")}>{balanced ? "Да" : "Не"} · {money(stats.totalDr)}</dd></div>
          </dl>
          <FileCheck issues={issues} what="SAF-T файла" detail="дали XML е изправен, дебит и кредит на всеки запис, общите суми, салдата на сметките, връзките към клиенти и доставчици и сумите по фактури и плащания" />
          <a href={`/reports/saft?from=${from}&to=${to}`} className="mt-5 inline-flex h-12 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"><Download size={18} />Изтегли XML</a>
        </Card>
        <Explain title="Какво е SAF-T">
          Файл в общ европейски формат, с който НАП получава цялото счетоводство: сметкоплан, салда, всички записи, фактури и плащания. Задължителен е първо за големите фирми, а за останалите ще стане постепенно. Преди подаване файлът трябва да се провери с валидатора на НАП. Проверете и дали всички клиенти и доставчици имат ЕИК.
        </Explain>
      </div>
    </>
  );
}
