import Link from "next/link";
import { ChevronRight, LogOut } from "lucide-react";
import { Card, PageHeader } from "@/components/ui";
import { currentRole, isAccountantMode } from "@/lib/access";
import { ROLES } from "@/lib/auth";
import { setAccountantMode } from "@/lib/auth-actions";
import { TONE, hiddenCount, navFor } from "@/lib/nav";
import { getCompany } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function More() {
  const [{ user, role }, accMode, c] = await Promise.all([currentRole(), isAccountantMode(), getCompany()]);
  const mode = { acc: accMode, vat: c.vat_registered };
  const hidden = hiddenCount(mode);
  return (
    <>
      <PageHeader title="Всички функции" />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-100 font-semibold text-slate-600">{user.name.slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{user.name}</span><span className="block text-sm text-slate-500">{ROLES[role]}</span></span>
        <a href="/logout" className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><LogOut size={16} />Изход</a>
      </Card>
      <Card className="mb-4 p-4">
        <form action={setAccountantMode} className="flex items-center gap-3">
          <input type="hidden" name="on" value={accMode ? "0" : "1"} />
          <input type="hidden" name="next" value="/more" />
          <span className="min-w-0 flex-1"><span className="block font-medium">Режим за счетоводител</span><span className="block text-sm text-slate-500">{accMode ? "Включен: виждате всички функции и счетоводните записи (Дт/Кт) при документите." : "Изключен: менюто показва само това, което трябва на собственика. Счетоводните записи са скрити."}</span></span>
          <button role="switch" aria-checked={accMode} aria-label="Режим за счетоводител" className={"relative h-7 w-12 shrink-0 rounded-full transition " + (accMode ? "bg-emerald-600" : "bg-slate-300")}>
            <span className={"absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all " + (accMode ? "left-[22px]" : "left-0.5")} />
          </button>
        </form>
      </Card>
      <p className="mb-4 text-sm text-slate-600">Функциите са подредени в реда, в който протича работата: първо документите, после парите и заплатите, накрая месечното и годишното приключване.</p>
      {hidden > 0 && <p className="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-600">Скрити са {hidden} {hidden === 1 ? "функция" : "функции"}.{!accMode && " Функциите за счетоводителя (ръчни записи, годишно приключване, SAF-T и др.) се виждат в режим за счетоводител."}{!c.vat_registered && " Разделът ДДС е скрит, защото фирмата не е регистрирана по ДДС."}</p>}
      <div className="space-y-6">
        {navFor(mode).map((g) => (
          <section key={g.key}>
            <h2 className="mb-2 flex items-center gap-2 px-1 font-semibold">
              {g.step && <span className={"grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs " + TONE[g.key].badge}>{g.step}</span>}{g.title}
            </h2>
            <p className="mb-2 px-1 text-sm text-slate-500">{g.text}</p>
            <Card className="relative divide-y divide-slate-100 overflow-hidden">
              <span className={"absolute inset-y-0 left-0 w-1 bg-gradient-to-b " + TONE[g.key].bar} />
              {g.items.map(({ href, label, text, icon: Icon }) => (
                <Link key={href} href={href} className="flex items-center gap-3 p-4 hover:bg-slate-50 active:bg-slate-50">
                  <span className={"grid h-10 w-10 shrink-0 place-items-center rounded-xl " + TONE[g.key].tile}><Icon size={19} /></span>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span><span className="block text-sm text-slate-500">{text}</span></span>
                  <ChevronRight size={18} className="shrink-0 text-slate-400" />
                </Link>
              ))}
            </Card>
          </section>
        ))}
      </div>
    </>
  );
}
