"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, FileText, Users, ListChecks, Building2, Menu, ChevronsUpDown, LogOut, UserCircle2, LayoutGrid } from "lucide-react";
import { cx } from "./ui";
import NotificationBell, { type BellItem } from "./NotificationBell";
import { NAV, TONE, activeHref, groupOf, navAllowed, type NavMode } from "@/lib/nav";

const mobileNav = [
  { href: "/", label: "Начало", icon: Home },
  { href: "/invoices", label: "Фактури", icon: FileText },
  { href: "/simple", label: "Моят месец", icon: ListChecks },
  { href: "/employees", label: "Служители", icon: Users },
  { href: "/more", label: "Още", icon: Menu },
];

export default function AppShell({ children, company, user, bell = [], mode = { acc: true, vat: true } }: { children: React.ReactNode; company: { name: string; eik: string }; user?: { name: string; username: string }; bell?: BellItem[]; mode?: NavMode }) {
  const path = usePathname();
  const cur = activeHref(path);
  const active = (href: string) => href.split("#")[0] === cur;
  const mActive = (href: string): boolean => (href === "/more" ? !mobileNav.some((n) => n.href !== "/more" && mActive(n.href)) : href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="min-h-dvh">
      <aside className="print:hidden fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-slate-200 bg-white px-4 py-6 lg:flex">
        <div className="flex items-center gap-1">
        <Link href="/companies" title="Смени фирмата" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-slate-50">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white"><Building2 size={20} /></div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{company.name || "Фирма без име"}</p>
            <p className="text-xs text-slate-500">{company.eik ? `ЕИК ${company.eik}` : "Попълнете данните"}</p>
          </div>
          <ChevronsUpDown size={16} className="shrink-0 text-slate-400" />
        </Link>
        <NotificationBell items={bell} align="left" />
        </div>
        <nav className="-mx-2 mt-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-4">
          {NAV.map((g) => {
            // в опростения режим функциите за счетоводителя не са в менюто, освен ако сте на тази страница
            const items = g.items.filter((i) => navAllowed(i, mode) && (active(i.href) || (i.main && (mode.acc || !i.acc) && (mode.vat || !i.vat))));
            if (!items.length) return null;
            const t = TONE[g.key];
            return (
              <div key={g.key}>
                {g.key !== "home" && <p className="mb-1 flex items-center gap-2 px-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400" title={g.text}>
                  {g.step ? <span className={cx("grid h-4 w-4 place-items-center rounded-full text-[10px]", t.badge)}>{g.step}</span> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />}{g.title}
                </p>}
                <div className="space-y-0.5">
                  {items.map(({ href, label, icon: Icon }) => (
                    <Link key={href} href={href} className={cx(
                      "group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                      active(href) ? t.active : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                    )}>
                      <span className={cx("grid h-7 w-7 shrink-0 place-items-center rounded-lg transition", active(href) ? "bg-white/80 shadow-sm" : t.tile)}><Icon size={16} className={t.icon} strokeWidth={active(href) ? 2.4 : 2} /></span>{label}
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
          <Link href="/more" className={cx("flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition", path === "/more" ? "bg-emerald-50 text-emerald-800" : "text-slate-600 hover:bg-slate-50")}>
            <LayoutGrid size={18} />Всички функции
          </Link>
        </nav>
        {user && (
          <div className="flex items-center gap-2 border-t border-slate-100 px-2 pt-4">
            <Link href="/users" title="Потребители и парола" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-sm hover:text-slate-900">
              <UserCircle2 size={20} className="shrink-0 text-slate-400" /><span className="truncate font-medium text-slate-700">{user.name}</span>
            </Link>
            <a href="/logout" title="Изход" aria-label="Изход" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"><LogOut size={17} /></a>
          </div>
        )}
        <div className={cx("mt-3", "rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-500")}>
          Прототип. Данните се пазят само на този компютър. Нищо не се изпраща към НАП или НОИ.
        </div>
      </aside>

      <header className="print:hidden sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur lg:hidden">
        <Link href="/companies" className="flex min-w-0 items-center gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white"><Building2 size={18} /></div>
          <p className="truncate text-sm font-semibold">{company.name || "Фирма без име"}</p>
          <ChevronsUpDown size={15} className="shrink-0 text-slate-400" />
        </Link>
        {user && <a href="/logout" aria-label={`Изход (${user.name})`} title={`Изход (${user.name})`} className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100"><LogOut size={19} /></a>}
        <NotificationBell items={bell} />
      </header>

      <main className="print:m-0 print:p-0 px-4 pb-28 pt-5 md:px-8 md:pt-8 lg:ml-64 lg:pb-12">
        <div className="mx-auto max-w-5xl">
          {(() => { const g = path !== "/" && path !== "/more" ? groupOf(path) : undefined; return g && g.key !== "home" ? (
            <Link href="/more" className={cx("mb-3 inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold print:hidden", TONE[g.key].tile)}>
              {g.step && <span className={cx("grid h-4 w-4 place-items-center rounded-full text-[10px]", TONE[g.key].badge)}>{g.step}</span>}{g.title}
            </Link>
          ) : null; })()}
          {children}
        </div>
      </main>

      <nav className="print:hidden fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5">
          {mobileNav.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={cx("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", mActive(href) ? "text-emerald-700" : "text-slate-500")}>
              <Icon size={22} strokeWidth={mActive(href) ? 2.4 : 1.9} />{label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
