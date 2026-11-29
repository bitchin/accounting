import Link from "next/link";
import { CheckCircle2, ChevronRight, Circle, Rocket } from "lucide-react";
import { Card } from "./ui";
import { onboarding } from "@/lib/onboarding";
import { setOnboardingHidden } from "@/lib/company-actions";

/** Карта „Първи стъпки“: какво да въведете, за да заработи програмата. Изчезва, когато задължителните стъпки са готови. */
export default async function Onboarding({ welcome, force }: { welcome?: boolean; force?: boolean }) {
  const o = await onboarding().catch(() => null);
  if (!o || o.hidden) return null;
  const req = o.steps.filter((s) => !s.optional);
  if (req.every((s) => s.done) && !welcome && !force) return null;
  const done = o.steps.filter((s) => s.done).length;
  const next = o.steps.find((s) => !s.done && !s.optional) ?? o.steps.find((s) => !s.done);
  return (
    <Card className="relative mb-8 overflow-hidden p-5 md:p-6">
      <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-400 to-sky-400" />
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700"><Rocket size={22} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{welcome ? "Фирмата е създадена. Ето първите стъпки" : "Първи стъпки"}</h2>
          <p className="text-sm text-slate-600">Готови {done} от {o.steps.length}. Всяка стъпка се отмята сама, когато въведете данните. Незадължителните са отбелязани.</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-500 transition-all" style={{ width: `${Math.round((done / o.steps.length) * 100)}%` }} /></div>
        </div>
      </div>
      <ol className="mt-4 divide-y divide-slate-100">
        {o.steps.filter((s) => !s.done).map((s) => (
          <li key={s.key}>
            <Link href={s.href} className="flex items-center gap-3 py-3 hover:bg-slate-50/70">
              {s.done ? <CheckCircle2 size={20} className="shrink-0 text-emerald-600" /> : <Circle size={20} className={"shrink-0 " + (s === next ? "text-violet-500" : "text-slate-300")} />}
              <span className="min-w-0 flex-1">
                <span className={"block font-medium " + (s.done ? "text-slate-500 line-through decoration-slate-300" : "text-slate-900")}>{s.title}{s.optional && !s.done && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-500 no-underline">по желание</span>}</span>
                {!s.done && <span className="block text-sm text-slate-500">{s.text}</span>}
              </span>
              {!s.done && <ChevronRight size={18} className="shrink-0 text-slate-400" />}
            </Link>
          </li>
        ))}
      </ol>
      {done > 0 && (
        <details className="mt-2 text-sm text-slate-600">
          <summary className="cursor-pointer py-2 font-medium"><CheckCircle2 size={16} className="mr-1.5 inline text-emerald-600" />{done} готови стъпки</summary>
          <ul className="space-y-1 pb-1 pl-6">{o.steps.filter((s) => s.done).map((s) => <li key={s.key}><Link href={s.href} className="hover:underline">{s.title}</Link></li>)}</ul>
        </details>
      )}
      <form action={setOnboardingHidden} className="mt-2 text-right">
        <input type="hidden" name="hidden" value="1" />
        <button className="text-sm font-medium text-slate-500 hover:text-slate-800">Скрий първите стъпки</button>
      </form>
    </Card>
  );
}
