import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NAV, TONE, navFor, type NavMode } from "@/lib/nav";

/** Поредицата на работата: от документа до годишното приключване. */
export default function ProcessMap({ mode }: { mode?: NavMode }) {
  const steps = (mode ? navFor(mode) : NAV).filter((g) => g.step);
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Как протича работата</h2>
      <p className="mt-1 text-sm text-slate-600">Всяка стъпка използва резултата от предишната. Документите създават счетоводните записи, плащанията ги закриват, а в края на месеца и годината програмата събира всичко в декларациите.</p>
      <ol className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((g) => {
          const first = g.items.find((i) => i.main) ?? g.items[0];
          return (
            <li key={g.key}>
              <Link href={first.href} className="relative flex h-full items-start gap-3 overflow-hidden rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 transition hover:ring-emerald-300">
                <span className={"absolute inset-x-0 top-0 h-1 bg-gradient-to-r " + TONE[g.key].bar} />
                <span className={"grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold shadow-sm " + TONE[g.key].badge}>{g.step}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{g.title}</span>
                  <span className="mt-0.5 block text-sm text-slate-500">{g.text}</span>
                  <span className="mt-2 block text-xs text-slate-500">{g.items.filter((i) => i.main).map((i) => i.label).join(" · ")}</span>
                </span>
                <ChevronRight size={18} className="mt-1 shrink-0 text-slate-400" />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
