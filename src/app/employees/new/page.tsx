"use client";
import { useState } from "react";
import { checkEgn } from "@/lib/validate";
import Link from "next/link";
import { ArrowLeft, Check, FileSignature, Send, Wallet } from "lucide-react";
import { Card, Explain, cx } from "@/components/ui";
import { calcPay, ratesFor } from "@/lib/payroll";
import { addDaysIso, longDate, money, todayIso } from "@/lib/format";
import { hireEmployee } from "@/lib/actions";
import DateInput from "@/components/DateInput";

const input = "h-12 w-full rounded-xl border-0 bg-white px-3.5 text-base ring-1 ring-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500";
const steps = ["Кой", "Работа", "Заплата", "Преглед"];
const MIN_WAGE = ratesFor(new Date().getFullYear(), {}).minWage; // минимална заплата за годината (вградените ставки)

export default function Hire() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [egn, setEgn] = useState("");
  const [role, setRole] = useState("");
  const [start, setStart] = useState(() => addDaysIso(todayIso(), 7));
  const [hours, setHours] = useState<"8" | "4">("8");
  const [gross, setGross] = useState("");
  const g = Math.round((parseFloat(gross.replace(",", ".")) || 0) * 100);
  const p = calcPay(g);
  const notifyBy = new Date(new Date(start).getTime() - 864e5).toISOString();
  const tooLow = g > 0 && g < Math.round((MIN_WAGE * Number(hours)) / 8);

  return (
    <form action={hireEmployee} onKeyDown={(e) => { if (e.key === "Enter" && step < 3) e.preventDefault(); }}>
      {[["name", name], ["egn", egn], ["role", role], ["start", start], ["hours", hours], ["gross", gross]].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Link href="/employees" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Служители</Link>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Назначаване на служител</h1>
      <p className="mt-1 mb-6 text-slate-600">4 кратки стъпки. Ние подготвяме договора и документите за НАП.</p>

      <ol className="mb-6 flex items-center gap-2">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold transition", i < step ? "bg-emerald-600 text-white" : i === step ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-500")}>{i < step ? <Check size={16} /> : i + 1}</span>
            <span className={cx("hidden text-sm font-medium sm:block", i === step ? "text-slate-900" : "text-slate-500")}>{s}</span>
            {i < steps.length - 1 && <span className={cx("h-0.5 flex-1 rounded", i < step ? "bg-emerald-600" : "bg-slate-200")} />}
          </li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-5 md:p-6">
          {step === 0 && (
            <div className="space-y-5">
              <F label="Име и фамилия"><input className={input} value={name} placeholder="напр. Иван Петров" onChange={(e) => setName(e.target.value)} /></F>
              <F label="ЕГН" hint="Нужно е за декларацията до НАП. Пази се криптирано."><input className={input} inputMode="numeric" value={egn} onChange={(e) => setEgn(e.target.value)} />{/^\d{10}$/.test(egn) && checkEgn(egn) && <span className="mt-1 block text-sm text-rose-600">{checkEgn(egn)}</span>}</F>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-5">
              <F label="Длъжност" hint="Ние ще намерим кода по НКПД (класификатора на професиите)."><input className={input} value={role} onChange={(e) => setRole(e.target.value)} /></F>
              <F label="Първи работен ден"><DateInput className={input} value={start} onChange={(e) => setStart(e.target.value)} /></F>
              <F label="Работно време">
                <div className="grid grid-cols-2 gap-3">
                  {([["8", "Пълно, 8 часа"], ["4", "Половин, 4 часа"]] as const).map(([v, l]) => (
                    <button type="button" key={v} onClick={() => setHours(v)} className={cx("h-12 rounded-xl text-sm font-medium ring-1 transition", hours === v ? "bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500" : "ring-slate-200 hover:bg-slate-50")}>{l}</button>
                  ))}
                </div>
              </F>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-5">
              <F label="Брутна заплата на месец, EUR" hint="Брутна е сумата преди данъци и осигуровки."><input className={input} inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} /></F>
              {tooLow && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">Сумата е под минималната работна заплата ({money(Math.round((MIN_WAGE * Number(hours)) / 8))} при {hours} часа на ден). Законът не позволява това.</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Big label="Служителят получава по сметка" value={money(p.net)} tone="emerald" />
                <Big label="Струва на фирмата общо" value={money(p.cost)} tone="slate" />
              </div>
              <p className="text-sm text-slate-500">Разликата са данъкът ({money(p.tax)}) и осигуровките ({money(p.empTotal + p.erTotal)}), които плащате към държавата до 25-о число.</p>
            </div>
          )}
          {step === 3 && (
            <div>
              <p className="font-semibold">Готово за изпращане</p>
              <p className="mt-1 text-sm text-slate-600">{name}, {role.toLowerCase()}, от {longDate(start)}, {money(g)} бруто.</p>
              <ul className="mt-5 space-y-3">
                <Todo icon={FileSignature} title="Трудов договор" text="Готов за подпис от двете страни. Можете да го подпишете и електронно." />
                <Todo icon={Send} title="Уведомление до НАП" text={`Изпращаме го веднага. Крайният срок е ${longDate(notifyBy)}, денят преди първия работен ден.`} />
                <Todo icon={Wallet} title="Заплати" text="Служителят влиза в заплатите за декември. Първото плащане е до края на януари." />
              </ul>
            </div>
          )}

          <div className="mt-8 flex gap-3">
            {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="h-12 flex-1 rounded-xl text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none sm:px-6">Назад</button>}
            {step < 3
              ? <button key="next" type="button" disabled={(step === 0 && (!name.trim() || !!checkEgn(egn))) || (step === 1 && !role.trim()) || (step === 2 && (!g || tooLow))} onClick={() => setStep(step + 1)} className="h-12 flex-1 rounded-xl bg-slate-900 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40 sm:flex-none sm:px-8">Напред</button>
              : <button key="submit" type="submit" className="h-12 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white transition hover:bg-emerald-700 sm:flex-none sm:px-8">Назначи</button>}
          </div>
        </Card>

        <div className="lg:sticky lg:top-8 lg:self-start">
          <Explain title="Защо е важно">
            Държавата трябва да получи уведомление за договора <b>преди</b> служителят да започне работа. Ако това не стане, фирмата и служителят рискуват глоба за „работа без договор“. Ще ви напомним, ако не изпратите навреме.
          </Explain>
        </div>
      </div>
    </form>
  );
}

function F({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <div><label className="mb-1.5 block text-sm font-medium">{label}</label>{children}{hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}</div>;
}
function Big({ label, value, tone }: { label: string; value: string; tone: "emerald" | "slate" }) {
  return <div className={cx("rounded-xl p-4", tone === "emerald" ? "bg-emerald-50" : "bg-slate-100")}><p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></div>;
}
function Todo({ icon: Icon, title, text }: { icon: typeof Send; title: string; text: string }) {
  return <li className="flex gap-3 rounded-xl p-3 ring-1 ring-slate-200"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><Icon size={18} /></span><span><span className="block text-sm font-semibold">{title}</span><span className="block text-sm text-slate-600">{text}</span></span></li>;
}
