import Link from "next/link";
import { AlertOctagon, AlertTriangle, ArrowLeft, CheckCircle2, Info } from "lucide-react";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import { NOW } from "@/lib/queries";
import { period } from "@/lib/ledger-links";
import { runChecks, type Check } from "@/lib/acc-tools";
import PeriodFilter from "../PeriodFilter";
import LinkedText from "@/components/LinkedText";

export const dynamic = "force-dynamic";

const LOOK: Record<Check["level"], { icon: typeof Info; cls: string; label: string }> = {
  err: { icon: AlertOctagon, cls: "bg-rose-50 text-rose-700", label: "Грешка" },
  warn: { icon: AlertTriangle, cls: "bg-amber-50 text-amber-700", label: "За проверка" },
  info: { icon: Info, cls: "bg-sky-50 text-sky-700", label: "Сведение" },
  ok: { icon: CheckCircle2, cls: "bg-emerald-50 text-emerald-700", label: "Наред" },
};
const ORDER = { err: 0, warn: 1, info: 2, ok: 3 };

export default async function Checks({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { from, to } = period(sp, NOW.date);
  const list = (await runChecks(from, to)).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const count = (l: Check["level"]) => list.filter((c) => c.level === l).length;
  return (
    <>
      <Link href="/ledger/tools" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Инструменти</Link>
      <PageHeader title="Проверки на счетоводството" subtitle="Какво да се оправи, преди да подадете ДДС, SAF-T или годишния отчет" />
      <PeriodFilter from={from} to={to} />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Грешки" value={count("err")} tone="rose" />
        <StatTile label="За проверка" value={count("warn")} tone="amber" />
        <StatTile label="Сведения" value={count("info")} tone="sky" />
        <StatTile label="Наред" value={count("ok")} tone="emerald" />
      </div>
      <div className="space-y-3">
        {list.map((c) => {
          const L = LOOK[c.level];
          return (
            <Card key={c.key} className="p-4 md:p-5">
              <div className="flex items-start gap-3">
                <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", L.cls)}><L.icon size={20} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">{c.title}</h2>
                    <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium", L.cls)}>{L.label}{c.items?.length ? ` · ${c.items.length}` : ""}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600"><LinkedText text={c.text} /></p>
                  {!!c.items?.length && (
                    <details className="mt-2" open={c.level === "err"}>
                      <summary className="cursor-pointer text-sm font-medium text-emerald-700">Покажи ({c.items.length})</summary>
                      <ul className="mt-2 divide-y divide-slate-100 text-sm">
                        {c.items.map((i, k) => <li key={k} className="py-1.5">{i.href ? <Link href={i.href} className="hover:text-emerald-700 hover:underline">{i.label}</Link> : i.label}</li>)}
                      </ul>
                    </details>
                  )}
                  {c.href && c.level !== "ok" && <Link href={c.href} className="mt-2 inline-block text-sm font-semibold text-emerald-700 hover:underline">Отвори →</Link>}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      <div className="mt-6">
        <Explain title="Как да ги чета">
          <b>Грешка</b> означава, че отчетите излизат неверни и трябва да се поправи. <b>За проверка</b> обикновено е грешка, но може да има основание. <b>Сведение</b> е нещо необичайно, което е добре да знаете (например аванс от клиент). Натиснете ред, за да отворите сметката или документа.
        </Explain>
      </div>
    </>
  );
}
