import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, Clock, Moon, Settings2 } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { dayKind, monthDays, nightHours, tsData } from "@/lib/timesheet";
import { applyShift, clearTimesheet, deleteShift, saveShift, saveTimesheet, saveTsSettings, saveWorkMode, transferAction } from "@/lib/timesheet-actions";
import { money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";
import { avatar, initials } from "@/lib/people";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const WD = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const h = (x: number) => (Math.round(x * 100) / 100).toLocaleString("bg-BG");
const small = "h-10 w-full rounded-lg border-0 bg-white px-2 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500";

export default async function Timesheet({ searchParams }: { searchParams: Promise<{ p?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const pg = await db();
  const { rows, shifts, settings, leaves, approved } = await tsData(pg, y, m);
  const days = monthDays(y, m);
  const prev = new Date(Date.UTC(y, m - 2, 1)), next = new Date(Date.UTC(y, m, 1));
  const pk = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const hidden = <><input type="hidden" name="year" value={y} /><input type="hidden" name="month" value={m} /></>;
  const totalOt = rows.reduce((s, r) => s + r.ot.amountOt + r.ot.amountNight, 0);
  const anyHours = rows.some((r) => r.days.size > 0);

  return (
    <>
      <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title={`Табел за ${monthName(m - 1)} ${y}`} subtitle="Отработени часове по дни, смени, извънреден и нощен труд"
        action={<div className="flex gap-2"><Link href={`/payroll/timesheet?p=${pk(prev)}`} className="inline-flex h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">‹ {monthName(prev.getUTCMonth())}</Link><Link href={`/payroll/timesheet?p=${pk(next)}`} className="inline-flex h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{monthName(next.getUTCMonth())} ›</Link></div>} />
      <Notice err={sp.err} ok={sp.saved && "Записано."} />
      {approved && <p className="mb-4 rounded-xl bg-sky-50 p-4 text-sm text-sky-900 ring-1 ring-sky-100">Заплатите за месеца са одобрени, затова табелът е само за преглед.</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-5">
          {!approved && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><Clock size={18} />Попълни бързо по смяна</h2>
              <p className="mt-1 text-sm text-slate-600">Дните в отпуск и болничен се пропускат. После можете да поправите отделни дни ръчно.</p>
              <form action={applyShift} className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {hidden}
                <label className="col-span-2 text-sm sm:col-span-1 lg:col-span-2">Служител<select name="employee_id" className={input + " mt-1"}><option value="all">Всички</option>{rows.map(({ e }) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
                <label className="col-span-2 text-sm sm:col-span-1 lg:col-span-2">Смяна<select name="shift_id" className={input + " mt-1"}>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name} {s.start_at}–{s.end_at} ({h(s.hours)} ч.)</option>)}</select></label>
                <label className="col-span-2 text-sm sm:col-span-1 lg:col-span-2">Кои дни<select name="pattern" className={input + " mt-1"}><option value="work">Само работни дни</option><option value="all">Всеки ден</option><option value="2x2">2 дни работа, 2 почивка</option></select></label>
                <label className="text-sm lg:col-span-2">От<DateInput name="from" defaultValue={days[0]} min={days[0]} max={days.at(-1)} className={input + " mt-1"} /></label>
                <label className="text-sm lg:col-span-2">До<DateInput name="to" defaultValue={days.at(-1)} min={days[0]} max={days.at(-1)} className={input + " mt-1"} /></label>
                <div className="col-span-2 flex items-end sm:col-span-1 lg:col-span-2"><button className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Попълни</button></div>
              </form>
            </Card>
          )}

          {rows.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма служители на договор през този месец.</Card>}
          {rows.map(({ e, days: dm, ot }) => {
            const myLeaves = leaves.filter((l) => l.employee_id === e.id);
            const leaveOn = (d: string) => myLeaves.find((l) => d >= l.date_from && d <= l.date_to)?.kind;
            return (
              <Card key={e.id} className="p-4 md:p-5">
                <div id={`e${e.id}`} className="mb-3 flex flex-wrap items-center gap-3">
                  <div className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-semibold", avatar(e.id))}>{initials(e.name)}</div>
                  <div className="min-w-0 flex-1"><p className="font-semibold">{e.name}</p><p className="text-xs text-slate-500">{e.work_mode === "summed" ? `Сумирано работно време, период ${e.summed_months} мес.` : `Нормално работно време, ${e.hours} ч. на ден`} · ставка {money(Math.round(ot.rate))}/ч.</p></div>
                  <div className="text-right text-sm"><p className="tabular-nums"><b>{h(ot.worked)}</b> / {h(ot.norm)} ч.</p><p className="text-xs text-slate-500">отработени / норма</p></div>
                </div>
                <form action={saveTimesheet}>
                  {hidden}<input type="hidden" name="employee_id" value={e.id} />
                  <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
                    <table className="border-separate border-spacing-0.5 text-center text-xs">
                      <thead><tr><th className="w-14 text-left font-medium text-slate-500" />{days.map((d) => {
                        const k = dayKind(d), wd = new Date(d + "T00:00:00Z").getUTCDay();
                        return <th key={d} className={cx("min-w-[2.6rem] rounded px-0.5 py-1 font-medium", k === "holiday" ? "bg-rose-50 text-rose-700" : k === "weekend" ? "bg-slate-100 text-slate-500" : "text-slate-700")}>{Number(d.slice(8))}<br /><span className="font-normal">{WD[wd]}</span></th>;
                      })}</tr></thead>
                      <tbody>
                        <tr><td className="pr-1 text-left text-slate-500">Часове</td>{days.map((d) => {
                          const lv = leaveOn(d);
                          return <td key={d}>{lv ? <span className={cx("grid h-9 place-items-center rounded font-semibold", lv === "sick" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800")} title={lv === "sick" ? "Болничен" : "Отпуск"}>{lv === "sick" ? "Б" : lv === "paid" ? "О" : "Н"}</span>
                            : <input name={`h_${d}`} defaultValue={dm.get(d)?.hours || ""} inputMode="decimal" disabled={approved} aria-label={`Часове ${d}`} className="h-9 w-10 rounded border-0 bg-white text-center ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50" />}</td>;
                        })}</tr>
                        <tr><td className="pr-1 text-left text-slate-500"><Moon size={12} className="inline" /> нощ</td>{days.map((d) => (
                          <td key={d}>{leaveOn(d) ? null : <input name={`n_${d}`} defaultValue={dm.get(d)?.night || ""} inputMode="decimal" disabled={approved} aria-label={`Нощни часове ${d}`} className="h-8 w-10 rounded border-0 bg-indigo-50/50 text-center ring-1 ring-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:bg-slate-50" />}</td>
                        ))}</tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    {ot.ot50 > 0 && <span>Извънреден +{settings.ot_weekday}%: <b className="tabular-nums">{h(ot.ot50)} ч.</b></span>}
                    {ot.ot75 > 0 && <span>Почивни дни +{settings.ot_weekend}%: <b className="tabular-nums">{h(ot.ot75)} ч.</b></span>}
                    {ot.ot100 > 0 && <span>Празници +{settings.ot_holiday}%: <b className="tabular-nums">{h(ot.ot100)} ч.</b></span>}
                    {ot.night > 0 && <span>Нощни: <b className="tabular-nums">{h(ot.night)} ч.</b></span>}
                    {(ot.amountOt > 0 || ot.amountNight > 0) && <span className="font-semibold text-emerald-800">Доплащане {money(ot.amountOt + ot.amountNight)}</span>}
                    {ot.periodInfo && <span className="text-slate-600">Период {monthName(ot.periodInfo.from - 1)}–{monthName(ot.periodInfo.to - 1)}: {h(ot.periodInfo.worked)} от {h(ot.periodInfo.norm)} ч.{ot.periodInfo.closes ? " · периодът приключва този месец" : " · извънредните се смятат в края на периода"}</span>}
                    {!approved && <button className="ml-auto h-10 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800">Запази часовете</button>}
                  </div>
                </form>
                {!approved && (
                  <details className="mt-3 border-t border-slate-100 pt-3">
                    <summary className="cursor-pointer text-sm font-medium text-slate-600">Режим на работното време</summary>
                    <form action={saveWorkMode} className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {hidden}<input type="hidden" name="employee_id" value={e.id} />
                      <label className="col-span-2 text-sm sm:col-span-1">Режим<select name="work_mode" defaultValue={e.work_mode} className={small + " mt-1"}><option value="normal">Нормално (по дни)</option><option value="summed">Сумирано изчисляване</option></select></label>
                      <label className="text-sm">Период (месеци)<input name="summed_months" type="number" min={1} max={12} defaultValue={e.summed_months} className={small + " mt-1"} /></label>
                      <div className="flex items-end"><button className="h-10 w-full rounded-lg bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button></div>
                    </form>
                  </details>
                )}
              </Card>
            );
          })}
        </div>

        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Към заплатите</h2>
            <p className="mt-1 text-sm text-slate-600">Доплащането за извънреден и нощен труд за {monthName(m - 1)}: <b className="tabular-nums">{money(totalOt)}</b>.</p>
            {!approved && <form action={transferAction} className="mt-3">{hidden}<button disabled={!anyHours} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><ArrowRightLeft size={16} />Прехвърли в заплатите</button></form>}
            <p className="mt-2 text-xs text-slate-500">Сумите се добавят като бонуси със забележка „Табел“. При ново прехвърляне старите се заменят.</p>
            {!approved && anyHours && <div className="mt-3"><ConfirmDelete action={clearTimesheet} fields={{ year: y, month: m }} label="Изчисти табела за месеца" warning="Всички часове за месеца ще се изтрият." /></div>}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Clock size={18} />Смени</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {shifts.map((s) => <li key={s.id} className="flex items-center justify-between gap-2 py-2"><span>{s.name} <span className="text-slate-500">{s.start_at}–{s.end_at} · {h(s.hours)} ч.{nightHours(s.start_at, s.end_at) ? ` · ${h(Math.min(s.hours, nightHours(s.start_at, s.end_at)))} нощни` : ""}</span></span><ConfirmDelete small action={deleteShift} fields={{ id: s.id, year: y, month: m }} label="Изтрий" warning="Изтриване?" /></li>)}
            </ul>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-medium text-emerald-700">Нова смяна</summary>
              <form action={saveShift} className="mt-3 grid grid-cols-2 gap-2">
                {hidden}
                <input name="name" placeholder="Име" required className={small + " col-span-2"} />
                <label className="text-xs text-slate-500">Начало<input name="start_at" type="time" required defaultValue="08:00" className={small} /></label>
                <label className="text-xs text-slate-500">Край<input name="end_at" type="time" required defaultValue="17:00" className={small} /></label>
                <label className="text-xs text-slate-500">Работни часове<input name="hours" inputMode="decimal" required defaultValue="8" className={small} /></label>
                <div className="flex items-end"><button className="h-10 w-full rounded-lg bg-slate-900 text-sm font-semibold text-white">Добави</button></div>
              </form>
            </details>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Settings2 size={18} />Добавки</h2>
            <form action={saveTsSettings} className="mt-3 grid grid-cols-2 gap-2">
              {hidden}
              <label className="text-xs text-slate-500">Работен ден, %<input name="ot_weekday" type="number" min={50} defaultValue={settings.ot_weekday} className={small} /></label>
              <label className="text-xs text-slate-500">Почивен ден, %<input name="ot_weekend" type="number" min={75} defaultValue={settings.ot_weekend} className={small} /></label>
              <label className="text-xs text-slate-500">Празник, %<input name="ot_holiday" type="number" min={100} defaultValue={settings.ot_holiday} className={small} /></label>
              <label className="text-xs text-slate-500">Нощен труд, €/ч.<input name="night_rate" inputMode="decimal" defaultValue={(settings.night_rate / 100).toFixed(2)} className={small} /></label>
              <button className="col-span-2 h-10 rounded-lg bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
            </form>
          </Card>

          <Explain title="Как се смята">
            Извънредният труд се плаща с поне 50% отгоре в работен ден, 75% в почивен и 100% в празник (чл. 262 КТ). Нощен труд е между 22:00 и 6:00 и се доплаща за всеки час. При сумирано изчисляване часовете се сравняват с нормата за целия период и извънредните се плащат в последния месец. Ставките са примерни, проверете колективния договор.
          </Explain>
        </div>
      </div>
    </>
  );
}
