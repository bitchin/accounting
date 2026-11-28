import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getEmployee } from "@/lib/queries";
import { db } from "@/lib/db";
import { ensureTimesheet } from "@/lib/timesheet";
import { ensureNapCodes } from "@/lib/nap-codes";
import { empExtra, ensurePayrollExt, positions, salaryHistory } from "@/lib/payroll-ext";
import MonthInput from "@/components/MonthInput";
import { money, todayIso } from "@/lib/format";
import { CONTRACT_TYPES } from "@/lib/payroll";
import { input } from "@/lib/styles";
import { deleteEmployee, updateEmployee } from "@/lib/edit-actions";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function EditEmployee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const e = await getEmployee(Number(id));
  if (!e) notFound();
  const pg = await db();
  await ensureTimesheet(pg);
  await ensureNapCodes(pg);
  await ensurePayrollExt(pg);
  const extra = (await pg.query<{ email: string | null; nkpd: string | null; telk_from: string | null; telk_to: string | null }>("select email, nkpd, telk_from::text, telk_to::text from employees where id=$1", [e.id])).rows[0];
  const email = extra?.email ?? "", nkpd = extra?.nkpd ?? "";
  const [ex, pos, hist] = await Promise.all([empExtra(pg), positions(pg), salaryHistory(pg, e.id)]);
  const ct = ex.get(e.id)?.contract_type ?? "labour", posId = ex.get(e.id)?.position_id ?? "";
  return (
    <>
      <Link href={`/employees/${e.id}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{e.name}</Link>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-3xl">Редакция на служител</h1>
      <Notice err={sp.err} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-5 md:p-6">
          <form action={updateEmployee} className="space-y-4">
            <input type="hidden" name="id" value={e.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">Име и фамилия</label><input name="name" required defaultValue={e.name} className={input} /></div>
              <div><label className="mb-1.5 block text-sm font-medium">ЕГН</label><input name="egn" required defaultValue={e.egn} inputMode="numeric" maxLength={10} className={input} /></div>
            </div>
            <div><label className="mb-1.5 block text-sm font-medium">Длъжност</label><input name="role" required defaultValue={e.role} className={input} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">Вид договор</label>
                <select name="contract_type" defaultValue={ct} className={input}>{Object.entries(CONTRACT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <p className="mt-1 text-xs text-slate-500">Договор за управление: без класа, платен отпуск и болнични от фирмата, без осигуровки за безработица. Самоосигуряващ се: без заплата, осигуровките са в „Самоосигуряващи се“.</p></div>
              <div><label className="mb-1.5 block text-sm font-medium">Длъжност по щатното разписание</label>
                <select name="position_id" defaultValue={posId} className={input}><option value="">— няма —</option>{pos.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">Бруто заплата, EUR</label><input name="gross" required defaultValue={(e.gross / 100).toFixed(2)} inputMode="decimal" className={input} />
                <label className="mb-1.5 mt-2 block text-xs font-medium text-slate-600">Ако я променяте: в сила от месец</label>
                <MonthInput name="gross_from" defaultValue={todayIso().slice(0, 7)} className={input} aria-label="Новата заплата важи от месец" />
                <p className="mt-1 text-xs text-slate-500">Минали месеци остават със старата заплата. Обикновено това е месецът от допълнителното споразумение.</p>
                {hist.length > 0 && <p className="mt-1 text-xs text-slate-500">История: {hist.map((h) => `${money(h.gross)} от ${h.valid_from.slice(5, 7)}.${h.valid_from.slice(0, 4)}`).join(" · ")}</p>}
              </div>
              <div><label className="mb-1.5 block text-sm font-medium">Начало на работа</label><DateInput name="start" required defaultValue={e.start_date} className={input} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">Часа на ден</label>
                <select name="hours" defaultValue={e.hours} className={input}>{[8, 7, 6, 4, 2].map((h) => <option key={h} value={h}>{h} часа{h < 8 ? " (непълно)" : ""}</option>)}</select></div>
              <div><label className="mb-1.5 block text-sm font-medium">Платен отпуск, дни годишно</label><input name="leave_per_year" type="number" min={20} defaultValue={e.leave_per_year} className={input} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">Неизползван отпуск отпреди програмата, дни</label><input name="leave_carry" type="number" min={0} defaultValue={e.leave_carry || ""} placeholder="0" className={input} /></div>
              <div><label className="mb-1.5 block text-sm font-medium">За коя година е</label><input name="leave_carry_year" type="number" min={2000} max={2100} defaultValue={e.leave_carry_year ?? Number(e.start_date.slice(0, 4)) - 1} className={input} /></div>
            </div>
            <p className="-mt-2 text-xs text-slate-500">Ако служителят има неизползван отпуск от години, в които не сте работили с програмата, въведете го тук. Отпускът се погасява 2 години след края на годината, за която е полагаем (чл. 176а КТ).</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="mb-1.5 block text-sm font-medium">Стаж преди постъпване, години</label><input name="prior_years" type="number" min={0} defaultValue={Math.floor(e.prior_months / 12)} className={input} /></div>
              <div><label className="mb-1.5 block text-sm font-medium">и месеци</label><input name="prior_mon" type="number" min={0} max={11} defaultValue={e.prior_months % 12} className={input} /></div>
              <div><label className="mb-1.5 block text-sm font-medium">Класа, % на година</label><input name="class_pct" inputMode="decimal" defaultValue={String(e.class_pct).replace(".", ",")} className={input} /></div>
            </div>
            <p className="-mt-2 text-xs text-slate-500">Допълнителното възнаграждение за стаж е поне 0,6% от заплатата за всяка година трудов стаж. Пише се в трудовата книжка.</p>
            <div><label className="mb-1.5 block text-sm font-medium">IBAN за заплатата</label><input name="iban" defaultValue={e.iban ?? ""} placeholder="BG.." className={input} /></div>
            <div><label className="mb-1.5 block text-sm font-medium">Код по НКПД на длъжността</label><input name="nkpd" defaultValue={nkpd} inputMode="numeric" placeholder="напр. 75141001" className={input} /><p className="mt-1 text-xs text-slate-500">8 цифри от Националната класификация на професиите. Нужен е за трудовия договор и Декларация 1.</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="mb-1.5 block text-sm font-medium">ТЕЛК 50% и повече: от</label><DateInput name="telk_from" defaultValue={extra?.telk_from ?? ""} className={input} /></div>
              <div><label className="mb-1.5 block text-sm font-medium">до (празно = пожизнено)</label><DateInput name="telk_to" defaultValue={extra?.telk_to ?? ""} className={input} /></div>
            </div>
            <p className="-mt-2 text-xs text-slate-500">Попълнете само ако служителят е подал декларация за облекчението по чл. 18 ЗДДФЛ при вас. Данъкът се намалява всеки месец.</p>
            <div><label className="mb-1.5 block text-sm font-medium">Имейл за фишовете</label><input name="email" type="email" defaultValue={email} placeholder="ime@primer.bg" className={input} /></div>
            <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази промените</button>
          </form>
        </Card>
        <div className="space-y-4">
          <Explain title="Какво става при промяна">
            Новата заплата важи за месеците, които още не са одобрени. Ако променяте заплатата, длъжността или работното време, трябва допълнително споразумение и ново уведомление до НАП до 7 дни.
          </Explain>
          <ConfirmDelete action={deleteEmployee} fields={{ id: e.id }} label="Изтрий служителя" warning="Само ако е добавен по грешка." />
        </div>
      </div>
    </>
  );
}
