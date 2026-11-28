import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileSignature, FilePlus2, Send, CheckCircle2, Pencil } from "lucide-react";
import { listGenerated } from "@/lib/templates-db";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { deleteLeave } from "@/lib/edit-actions";
import { cancelTermination, markNoiSent, saveSettlement, terminateEmployee } from "@/lib/hr-actions";
import { Badge, Card, Explain, cx } from "@/components/ui";
import { employeeLeaveInfo, getEmployee, listLeaves, statusToday, NOW } from "@/lib/queries";
import { LEAVE_KINDS, workdaysBetween, type LeaveKind } from "@/lib/payroll";
import { SETTLEMENT, SETTLEMENT_ORDER, suggestSettlement } from "@/lib/final-settlement";
import { input } from "@/lib/styles";
import { longDate, money, shortDate } from "@/lib/format";
import LeaveForm from "./LeaveForm";
import Attachments from "@/components/Attachments";
import { avatar, initials, statusUi } from "@/lib/people";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const REASONS = [
  ["325-1", "По взаимно съгласие (чл. 325, ал. 1, т. 1)"],
  ["326", "По желание на служителя с предизвестие (чл. 326)"],
  ["71", "В срока за изпитване (чл. 71)"],
  ["327", "От служителя без предизвестие (чл. 327)"],
  ["328", "От работодателя с предизвестие (чл. 328)"],
  ["330", "Дисциплинарно уволнение (чл. 330)"],
] as const;
const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);


export default async function Employee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; err?: string; saved?: string; ended?: string }> }) {
  const id = Number((await params).id);
  const e = await getEmployee(id);
  if (!e) notFound();
  const [leaves, docs] = await Promise.all([listLeaves(id), listGenerated(id)]);
  const sp = await searchParams;
  const isNew = sp.new;
  const s = e.end_date && e.end_date < NOW.date ? { label: "Напуснал", tone: "slate" as const } : statusUi[statusToday(e, leaves)];
  const lv = await employeeLeaveInfo(e);
  const left = lv.left;
  const yearsHere = Math.floor((Date.parse((e.end_date ?? NOW.date) + "T00:00:00Z") - Date.parse(e.start_date + "T00:00:00Z")) / (365.25 * 864e5));
  const sugg = e.end_date ? suggestSettlement({ unusedDays: Math.max(0, left), avgDaily: lv.avgDaily, gross: e.gross, yearsHere, reason: e.end_reason }) : {};
  const eur = (c?: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
  const notifyBy = new Date(new Date(e.start_date).getTime() - 864e5).toISOString().slice(0, 10);
  return (
    <>
      <Link href="/employees" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Служители</Link>
      {isNew && <div className="mb-5 flex gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-100"><CheckCircle2 size={20} className="shrink-0 text-emerald-600" />Служителят е добавен. Прегледайте договора и изпратете уведомлението до НАП до {longDate(notifyBy)}.</div>}
      <Notice err={sp.err} ok={(sp.saved && "Промените са запазени.") || (sp.ended && "Договорът е прекратен. Подайте уведомлението до НАП до 7 дни.")} />
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div className={cx("grid h-16 w-16 place-items-center rounded-full text-lg font-semibold", avatar(e.id))}>{initials(e.name)}</div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{e.name}</h1>
          <p className="text-slate-500">{e.role} · <Badge tone={s.tone}>{s.label}</Badge></p>
        </div>
        <Link href={`/employees/${e.id}/edit`} className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Pencil size={16} />Редактирай</Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            <Info label="Бруто заплата" value={money(e.gross)} />
            <Info label="Работно време" value={`${e.hours} часа`} />
            <Info label="Започнал на" value={shortDate(e.start_date) + " " + e.start_date.slice(0, 4)} />
            <Info label="Остава отпуск" value={`${left} дни`} />
          </Card>

          <Card className="scroll-mt-20 p-5" id="leaves">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Отпуски и болнични</h2></div>
            {leaves.length === 0 && <p className="text-sm text-slate-500">Още няма записани.</p>}
            <ul className="divide-y divide-slate-100">
              {leaves.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-3">
                  <div><p className="text-sm font-medium">{shortDate(l.date_from)} – {shortDate(l.date_to)} <Badge tone={LEAVE_KINDS[l.kind as LeaveKind]?.tone ?? "slate"}>{LEAVE_KINDS[l.kind as LeaveKind]?.short ?? l.kind}</Badge></p><p className="text-xs text-slate-500">{workdaysBetween(l.date_from, l.date_to)} работни дни{l.kind === "sick" ? ` · ${l.sick_reason ?? "общо заболяване"}${l.sheet_no ? ` · БЛ ${l.sheet_no}` : ""}` : l.sick_reason ? ` · ${l.sick_reason}` : ""}{l.note ? ` · ${l.note}` : ""}</p></div>
                  <div className="flex items-center gap-1">{l.kind === "sick" && <form action={markNoiSent}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="employee_id" value={e.id} /><input type="hidden" name="date" value={NOW.date} /><button className={l.noi_sent ? "rounded-lg px-2 py-1 text-xs font-medium text-emerald-700" : "rounded-lg px-2 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-50"} title="Приложение 9 до НОИ">{l.noi_sent ? "НОИ ✓" : "Подадено в НОИ?"}</button></form>}<ConfirmDelete small action={deleteLeave} fields={{ id: l.id, employee_id: e.id }} label="Изтрий" warning="Изтриване?" /></div>
                </li>
              ))}
            </ul>
            <LeaveForm employeeId={e.id} today={NOW.date} />
          </Card>

          {lv.years.length > 0 && (
            <Card className="p-5">
              <h2 className="font-semibold">Платен годишен отпуск по години</h2>
              <p className="mt-1 text-sm text-slate-500">Ползваният отпуск се приспада първо от най-старата година. Отпускът за всяка година може да се ползва до 2 години след нейния край (чл. 176а КТ).</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Година</th><th className="text-right">Полагаем</th><th className="text-right">Ползван</th><th className="text-right">Остава</th><th className="pl-3">Важи до</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {lv.years.map((r) => (
                      <tr key={r.year} className={r.expired ? "text-slate-400" : ""}>
                        <td className="py-2 font-medium">{r.year}</td><td className="text-right tabular-nums">{r.entitled}</td><td className="text-right tabular-nums">{r.used}</td>
                        <td className={cx("text-right font-semibold tabular-nums", r.left < 0 && "text-rose-700")}>{r.left}</td>
                        <td className="pl-3">{r.expired ? (r.left > 0 ? "погасен по давност" : "—") : shortDate(r.expires) + " " + r.expires.slice(0, 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lv.expired > 0 && <p className="mt-2 text-xs text-amber-800">{lv.expired} дни отпуск са погасени по давност и не се дължат.</p>}
            </Card>
          )}

          {e.end_date && (
            <Card className="scroll-mt-20 p-5" id="settlement">
              <h2 className="font-semibold">Окончателен разчет</h2>
              <p className="mt-1 text-sm text-slate-500">Изберете дължимите обезщетения. Те ще се добавят в заплатата за {e.end_date.slice(5, 7)}.{e.end_date.slice(0, 4)} с правилното облагане и осигуряване. Средно дневно брутно: {money(Math.round(lv.avgDaily))}.</p>
              <form action={saveSettlement} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="days_224" value={Math.max(0, left)} />
                {SETTLEMENT_ORDER.map((k) => (
                  <div key={k} className="rounded-xl p-3 ring-1 ring-slate-200">
                    <label className="flex items-start gap-3">
                      <input type="checkbox" name={`on_${k}`} defaultChecked={k === "224" && left > 0} className="mt-1 h-5 w-5" />
                      <span className="min-w-0 flex-1 text-sm"><b className="block">{SETTLEMENT[k].label}</b><span className="text-slate-500">{SETTLEMENT[k].hint} {SETTLEMENT[k].insurable ? "Облага се и се осигурява." : "Облага се, не се осигурява."}</span></span>
                      <input name={`a_${k}`} defaultValue={eur(sugg[k])} inputMode="decimal" aria-label="Сума, €" className={input + " h-10 w-28 text-right"} />
                    </label>
                  </div>
                ))}
                {left > 0 && <p className="text-xs text-slate-500">Неизползван отпуск: {left} дни × {money(Math.round(lv.avgDaily))}.</p>}
                <button className="h-10 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800">Добави в заплатата</button>
              </form>
            </Card>
          )}
          <Attachments entity="employee" id={e.id} back={`/employees/${e.id}`} title="Документи на служителя (сканирани)" />
        </div>

        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Документи</h2>
            <Link href={`/employees/${e.id}/contract`} className="mt-3 flex items-center gap-3 rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><FileSignature size={18} /></span>
              <span className="text-sm"><b className="block">Трудов договор</b><span className="text-slate-500">Преглед и печат</span></span>
            </Link>
            <Link href={`/employees/${e.id}/notice`} className="mt-2 flex items-center gap-3 rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-sky-50 text-sky-700"><Send size={18} /></span>
              <span className="text-sm"><b className="block">Уведомление по чл. 62 КТ</b><span className={e.notified_at ? "text-emerald-700" : "text-amber-700"}>{e.notified_at ? `Подадено на ${shortDate(e.notified_at)}` : `Не е подадено · срок ${longDate(notifyBy)}`}</span></span>
            </Link>
            {e.end_date && (
              <Link href={`/employees/${e.id}/notice?kind=end`} className="mt-2 flex items-center gap-3 rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-rose-50 text-rose-700"><Send size={18} /></span>
                <span className="text-sm"><b className="block">Уведомление за прекратяване</b><span className={e.end_notified_at ? "text-emerald-700" : "text-amber-700"}>{e.end_notified_at ? `Подадено на ${shortDate(e.end_notified_at)}` : `Не е подадено · срок ${longDate(addDays(e.end_date, 7))}`}</span></span>
              </Link>
            )}
            <Link href={`/documents?employee=${e.id}`} className="mt-2 flex items-center gap-3 rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-violet-50 text-violet-700"><FilePlus2 size={18} /></span>
              <span className="text-sm"><b className="block">Нов документ по шаблон</b><span className="text-slate-500">Заповед, характеристика, служебна бележка…</span></span>
            </Link>
            {docs.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
                {docs.slice(0, 8).map((d) => <li key={d.id}><Link href={`/documents/saved/${d.id}`} className="flex justify-between gap-2 rounded-lg px-1 py-1 hover:bg-slate-50"><span className="truncate">{d.name.replace(` – ${e.name}`, "")}</span><span className="shrink-0 text-slate-500">{shortDate(d.created_at)}</span></Link></li>)}
              </ul>
            )}
          </Card>
          <Card className="scroll-mt-20 p-5" id="contract-end">
            <h2 className="font-semibold">Договор</h2>
            {e.end_date ? (
              <div className="mt-2 space-y-3 text-sm">
                <p className="text-slate-700">Прекратен от <b>{longDate(e.end_date)}</b>{e.end_reason ? ` · ${REASONS.find((r) => r[0] === e.end_reason)?.[1] ?? e.end_reason}` : ""}.</p>
                {left > 0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Неизползван отпуск: {left} дни. Дължи се обезщетение по чл. 224 КТ, около {money(Math.round(lv.avgDaily * left))}. <a href="#settlement" className="font-semibold underline">Окончателен разчет</a></p>}
                <ConfirmDelete action={cancelTermination} fields={{ id: e.id }} label="Отмени прекратяването" warning="Договорът отново ще е активен." />
              </div>
            ) : (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-medium text-rose-700">Прекрати договора…</summary>
                <form action={terminateEmployee} className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={e.id} />
                  <label className="block text-sm">Последен работен ден<DateInput name="end_date" required defaultValue={NOW.date} className={input + " mt-1"} /></label>
                  <label className="block text-sm">Основание
                    <select name="end_reason" className={input + " mt-1"}>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  </label>
                  <p className="text-xs text-slate-500">Заплатата за последния месец ще се изчисли само до тази дата. До 7 дни трябва да подадете уведомление в НАП.</p>
                  <button className="h-10 w-full rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700">Прекрати</button>
                </form>
              </details>
            )}
          </Card>
          <Explain title="Как се смята отпускът">
            Всеки служител има поне 20 работни дни платен отпуск годишно, в първата и последната година пропорционално. Болничните и отпускът по чл. 157 не намаляват годишния отпуск. При болничен за общо заболяване първите 3 работни дни от всеки лист плаща фирмата (70%), останалите НОИ. При трудова злополука, гледане на болен, бременност и раждане и отпуск за дете плаща НОИ от първия ден.
          </Explain>
        </div>
      </div>
    </>
  );
}
function Info({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 font-semibold tabular-nums">{value}</p></div>;
}
