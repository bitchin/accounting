import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { UserPlus } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader, StatTile, cx } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteEmployee } from "@/lib/edit-actions";
import { listEmployees, listLeaves, NOW, statusToday } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { avatar, initials, statusUi } from "@/lib/people";

export const dynamic = "force-dynamic";

export default async function Employees() {
  const [emps, leaves] = await Promise.all([listEmployees(), listLeaves()]);
  const active = emps.filter((e) => !e.end_date || e.end_date >= NOW.date);
  return (
    <>
      <PageHeader title="Служители" subtitle={`${emps.length} души · ${money(emps.reduce((s, e) => s + e.gross, 0))} бруто заплати на месец`}
        action={<div className="flex flex-wrap gap-2"><ExcelLink r="employees" /><ButtonLink href="/employees/new"><UserPlus size={18} />Назначи служител</ButtonLink></div>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile tone="violet" label="Служители" value={active.length} hint={emps.length > active.length ? `и ${emps.length - active.length} напуснали` : "на трудов договор"} />
        <StatTile tone="violet" label="Бруто на месец" value={money(active.reduce((s, e) => s + e.gross, 0))} hint="без извънреден труд и бонуси" href="/payroll" />
        <StatTile tone="sky" label="В отпуск днес" value={active.filter((e) => statusToday(e, leaves) === "leave").length} hint="платен отпуск" />
        <StatTile tone="amber" label="Болни днес" value={active.filter((e) => statusToday(e, leaves) === "sick").length} hint="болничен лист" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {emps.map((e) => {
          const s = statusUi[statusToday(e, leaves)];
          return (
            <Card key={e.id} className="relative p-4 transition hover:ring-violet-200 md:p-5">
              <div className="flex items-start gap-3">
                <Link href={`/employees/${e.id}`} className="flex min-w-0 flex-1 items-start gap-3">
                  <div className={cx("grid h-12 w-12 shrink-0 place-items-center rounded-full text-sm font-semibold", avatar(e.id))}>{initials(e.name)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{e.name}</p><Badge tone={s.tone}>{s.label}</Badge></div>
                    <p className="text-sm text-slate-500">{e.role}</p>
                  </div>
                </Link>
                <RowMenu actions={rowActions(e)} label={`Действия за ${e.name}`} slots={1} />
              </div>
              <Link href={`/employees/${e.id}`} className="block">
                <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-gradient-to-br from-violet-50/70 to-slate-50 p-3 text-center">
                  <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">Бруто</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums">{money(e.gross)}</dd></div>
                  <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">Отпуск</dt><dd className="mt-0.5 text-sm font-semibold">{e.leave_per_year - e.used} дни</dd></div>
                  <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">От</dt><dd className="mt-0.5 text-sm font-semibold">{shortDate(e.start_date)}</dd></div>
                </dl>
              </Link>
            </Card>
          );
        })}
      </div>
    </>
  );
}

function rowActions(e: Awaited<ReturnType<typeof listEmployees>>[number]): RowAction[] {
  const p = NOW.date.slice(0, 7);
  const a: RowAction[] = [
    { label: "Фиш за заплата", href: `/payroll/slip?p=${p}&e=${e.id}`, icon: "wallet", primary: true },
    { label: "Отвори", href: `/employees/${e.id}`, icon: "view" },
    { label: "Редактирай", href: `/employees/${e.id}/edit`, icon: "edit" },
    { label: "Трудов договор (печат)", href: `/employees/${e.id}/contract`, icon: "print" },
    { label: "Отпуск или болничен", href: `/employees/${e.id}#leaves`, icon: "leave" },
    { label: "Уведомление по чл. 62", href: `/employees/${e.id}/notice`, icon: "send" },
    { label: "Документ по шаблон", href: `/documents?employee=${e.id}`, icon: "doc" },
  ];
  if (e.end_date) a.push({ label: "Уведомление за прекратяване", href: `/employees/${e.id}/notice?kind=end`, icon: "send" });
  else a.push({ label: "Прекрати договора", href: `/employees/${e.id}#contract-end`, icon: "end" });
  a.push({ label: "Изтрий", action: deleteEmployee, fields: { id: e.id }, danger: true, confirm: "Само ако служителят е добавен по грешка. При одобрени заплати изтриването не е позволено." });
  return a;
}
