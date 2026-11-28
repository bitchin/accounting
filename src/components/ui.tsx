import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

export const cx = clsx;

export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return <div id={id} className={cx("rounded-2xl bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06),0_8px_24px_-12px_rgba(15,23,42,0.10)] ring-1 ring-slate-200/70", className)}>{children}</div>;
}

const badgeTones = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
  red: "bg-rose-50 text-rose-700 ring-rose-600/15",
  slate: "bg-slate-100 text-slate-700 ring-slate-500/15",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/15",
  sky: "bg-sky-50 text-sky-700 ring-sky-600/15",
};
export function Badge({ tone = "slate", children }: { tone?: keyof typeof badgeTones; children: ReactNode }) {
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", badgeTones[tone])}>{children}</span>;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 md:text-base">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link href={href} className={cx(
      "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.98]",
      variant === "primary" ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700" : "bg-white text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50",
    )}>{children}</Link>
  );
}

export function Explain({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-sky-50/70 p-4 ring-1 ring-sky-100">
      <p className="text-sm font-semibold text-sky-900">{title}</p>
      <div className="mt-1 text-sm leading-relaxed text-sky-900/80">{children}</div>
    </div>
  );
}

const statTones = {
  emerald: "from-emerald-500 to-teal-500", sky: "from-sky-500 to-cyan-500", violet: "from-violet-500 to-fuchsia-500",
  amber: "from-amber-500 to-orange-500", rose: "from-rose-500 to-pink-500", indigo: "from-indigo-500 to-blue-500", slate: "from-slate-500 to-slate-400",
};
/** Цветна плочка с число за горната част на страниците (обобщение). */
export function StatTile({ label, value, hint, tone = "emerald", href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: keyof typeof statTones; href?: string }) {
  const body = (
    <>
      <span className={cx("absolute inset-x-0 top-0 h-1 bg-gradient-to-r", statTones[tone])} />
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums text-slate-900 md:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = "relative block min-w-0 overflow-hidden rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_8px_24px_-12px_rgba(15,23,42,0.10)] ring-1 ring-slate-200/70";
  return href ? <Link href={href} className={cx(cls, "transition hover:ring-emerald-300")}>{body}</Link> : <div className={cls}>{body}</div>;
}
