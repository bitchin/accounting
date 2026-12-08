import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, CircleAlert, Lock, LockOpen } from "lucide-react";
import { Card, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { NOW } from "@/lib/queries";
import { monthSteps, type MonthStep } from "@/lib/month-close";
import { lockMonth, setMonthConfirm } from "@/lib/month-actions";
import { monthName } from "@/lib/format";
import LinkedText from "@/components/LinkedText";
import { plainText } from "@/lib/places";

export const dynamic = "force-dynamic";
const pad = (n: number) => String(n).padStart(2, "0");
const big = "inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold sm:w-auto";
const shift = (y: number, m: number, d: number) => { const t = y * 12 + (m - 1) + d; return [Math.floor(t / 12), (t % 12) + 1]; };

export default async function Month({ searchParams }: { searchParams: Promise<{ p?: string; s?: string; err?: string; locked?: string }> }) {
  const sp = await searchParams;
  const [dy, dm] = shift(NOW.year, NOW.month, -1); // по подразбиране: изминалият месец
  const pm = /^(\d{4})-(\d{2})$/.exec(sp.p ?? "");
  const y = pm ? Number(pm[1]) : dy, m = pm ? Number(pm[2]) : dm;
  const r = await monthSteps(y, m);
  const steps = r.steps.filter((s) => s.status !== "na"); // стъпки без данни се пропускат
  const skipped = r.steps.filter((s) => s.status === "na");
  const keys = [...steps.map((s) => s.key), "summary"];
  const firstOpen = steps.find((s) => s.status !== "done");
  const cur = keys.includes(sp.s ?? "") ? sp.s! : firstOpen?.key ?? "summary";
  const idx = keys.indexOf(cur);
  const [py, pmo] = shift(y, m, -1), [ny, nmo] = shift(y, m, 1);
  const base = `/month?p=${y}-${pad(m)}`;
  const nextKey = keys[idx + 1];
  const done = steps.filter((s) => s.status === "done").length;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <Link href={`/month?p=${py}-${pad(pmo)}`} aria-label="Предишен месец" className="flex h-11 w-11 items-center justify-center rounded-xl ring-1 ring-slate-200 hover:bg-slate-50"><ArrowLeft size={18} /></Link>
        <div className="text-center"><p className="text-xs uppercase tracking-wide text-slate-500">Приключване на месеца</p><h1 className="text-xl font-semibold md:text-2xl">{monthName(m - 1)} {y}</h1></div>
        <Link href={`/month?p=${ny}-${pad(nmo)}`} aria-label="Следващ месец" className="flex h-11 w-11 items-center justify-center rounded-xl ring-1 ring-slate-200 hover:bg-slate-50"><ArrowRight size={18} /></Link>
      </div>
      <Notice err={sp.err} ok={sp.locked && `Месецът е заключен до ${r.to.split("-").reverse().join(".")}.`} />
      <div className="mb-2 flex gap-1.5" aria-label="Напредък">
        {steps.map((s) => (
          <Link key={s.key} href={`${base}&s=${s.key}`} title={s.title} className={cx("h-2.5 flex-1 rounded-full", s.status === "done" ? "bg-emerald-500" : s.status === "warn" ? "bg-amber-400" : "bg-slate-200", s.key === cur && "ring-2 ring-slate-900 ring-offset-1")} />
        ))}
        <Link href={`${base}&s=summary`} title="Резюме" className={cx("h-2.5 w-6 rounded-full", cur === "summary" ? "bg-slate-900" : "bg-slate-300")} />
      </div>
      <p className="mb-5 text-sm text-slate-500">{done} от {steps.length} стъпки са готови{skipped.length > 0 && ` · пропуснати, защото няма данни: ${skipped.map((s) => s.title.toLowerCase()).join(", ")}`}</p>

      {cur === "summary" ? <Summary r={r} steps={steps} base={base} period={`${y}-${pad(m)}`} /> : <StepView s={steps.find((s) => s.key === cur)!} n={idx + 1} total={steps.length} period={`${y}-${pad(m)}`} next={nextKey} base={base} prev={keys[idx - 1]} />}
    </div>
  );
}

function StepView({ s, n, total, period, next, prev, base }: { s: MonthStep; n: number; total: number; period: string; next: string; prev?: string; base: string }) {
  const go = `${base}&s=${next}`;
  return (
    <Card className="p-5 md:p-7">
      <p className="text-sm font-medium text-slate-500">Стъпка {n} от {total} · {s.title}</p>
      <h2 className="mt-1 text-xl font-semibold leading-snug md:text-2xl">{s.question}</h2>
      {s.facts.length > 0 && <ul className="mt-4 space-y-1 text-slate-700">{s.facts.map((f) => <li key={f} className="flex gap-2"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-slate-400" />{f}</li>)}</ul>}
      {s.problems.length > 0 && <ul className="mt-4 space-y-1.5 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">{s.problems.map((f) => <li key={f} className="flex gap-2"><CircleAlert size={18} className="mt-0.5 shrink-0" /><span><LinkedText text={f} /></span></li>)}</ul>}
      {s.status === "done" && <p className="mt-4 flex items-center gap-2 font-medium text-emerald-700"><CheckCircle2 size={20} />Тази стъпка е готова.</p>}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {s.links.filter((l) => l.primary).map((l) => <Link key={l.href} href={l.href} className={big + " bg-emerald-600 text-white hover:bg-emerald-700"}>Направи го: {l.label}</Link>)}
        {s.confirmable && !s.blocked && s.status !== "done" && (
          <>
            <form action={setMonthConfirm} className="contents"><input type="hidden" name="period" value={period} /><input type="hidden" name="step" value={s.key} /><input type="hidden" name="on" value="1" /><input type="hidden" name="next" value={next} />
              <button className={big + (s.links.some((l) => l.primary) ? " ring-1 ring-slate-300 hover:bg-slate-50" : " bg-emerald-600 text-white hover:bg-emerald-700")}>Готово, всичко е направено</button>
              <button className={big + " ring-1 ring-slate-300 hover:bg-slate-50"}>Няма такова този месец</button></form>
          </>
        )}
        {(!s.confirmable || s.blocked || s.status === "done") && <Link href={go} className={big + (s.status === "done" ? " bg-emerald-600 text-white hover:bg-emerald-700" : " ring-1 ring-slate-300 hover:bg-slate-50")}>{s.status === "done" ? "Напред" : "Мина ми, към следващата"}<ArrowRight size={18} /></Link>}
        {s.confirmable && s.confirmed && (
          <form action={setMonthConfirm}><input type="hidden" name="period" value={period} /><input type="hidden" name="step" value={s.key} /><input type="hidden" name="on" value="0" /><button className="h-11 text-sm text-slate-500 underline">Отмени потвърждението</button></form>
        )}
      </div>
      {s.links.filter((l) => !l.primary).length > 0 && <p className="mt-4 text-sm text-slate-600">Други връзки: {s.links.filter((l) => !l.primary).map((l, i) => <span key={l.href}>{i > 0 && " · "}<Link href={l.href} className="font-medium text-sky-700 underline">{l.label}</Link></span>)}</p>}
      <details className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
        <summary className="cursor-pointer font-medium">Защо е важно?</summary>
        <p className="mt-2"><b>Какво се случва:</b> {s.what}</p><p className="mt-2"><b>Ако го пропуснете:</b> {s.after}</p>
      </details>
      {prev && <Link href={`${base}&s=${prev}`} className="mt-4 inline-flex h-11 items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Предишна стъпка</Link>}
    </Card>
  );
}

function Summary({ r, steps, base, period }: { r: Awaited<ReturnType<typeof monthSteps>>; steps: MonthStep[]; base: string; period: string }) {
  const icon = (s: MonthStep) => s.status === "done" ? <CheckCircle2 size={20} className="text-emerald-600" /> : s.status === "warn" ? <CircleAlert size={20} className="text-amber-500" /> : <Circle size={20} className="text-slate-300" />;
  return (
    <Card className="p-5 md:p-7">
      <h2 className="text-xl font-semibold md:text-2xl">{r.locked ? "Месецът е приключен и заключен" : r.ready ? "Всичко важно е готово" : "Остава още нещо"}</h2>
      <ul className="mt-4 divide-y divide-slate-100">
        {steps.map((s) => (
          <li key={s.key}><Link href={`${base}&s=${s.key}`} className="flex items-center gap-3 py-3 hover:bg-slate-50">
            {icon(s)}<span className="min-w-0 flex-1"><span className="block font-medium">{s.title}{s.critical && <span className="ml-2 text-xs font-normal text-slate-500">задължително</span>}</span>
              <span className="block text-sm text-slate-500">{s.status === "done" ? "Готово" : (s.problems[0] ? plainText(s.problems[0]) : "Още не е потвърдено")}</span></span>
            <ArrowRight size={16} className="shrink-0 text-slate-400" /></Link></li>
        ))}
      </ul>
      {r.locked ? (
        <p className="mt-5 flex items-center gap-2 font-medium text-emerald-700"><Lock size={18} />Заключено до {r.to.split("-").reverse().join(".")}. Документите за месеца вече не могат да се променят.</p>
      ) : (
        <div className="mt-5">
          {!r.ready && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">Не може да заключите, докато не са готови: {r.criticalOpen.map((s) => s.title).join(", ")}.</p>}
          <form action={lockMonth}><input type="hidden" name="period" value={period} />
            <button disabled={!r.ready} className={big + " bg-slate-900 text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"}><LockOpen size={18} />Заключи месеца</button></form>
          <p className="mt-3 text-sm text-slate-600">След заключване фактури, плащания и записи с дата в този месец не могат да се добавят, променят или трият. Собственикът може да отключи от „Настройки“, ако се наложи поправка.</p>
        </div>
      )}
    </Card>
  );
}
