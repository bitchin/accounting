import Link from "next/link";
import { BookOpen, Calculator, ClipboardCheck, FileText, Plus } from "lucide-react";
import { Badge, ButtonLink, Card, Explain, PageHeader, StatTile } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { deprRuns, listAssets, nextDeprMonth } from "@/lib/queries";
import { deleteAsset, runDepreciationAction, undoDepreciation } from "@/lib/asset-actions";
import { assetCat, bookCost, monthly } from "@/lib/assets";
import { money, monthName, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const LINKS = [
  { href: "/assets/book", title: "Инвентарна книга", text: "Регистър на всички активи за печат", icon: BookOpen },
  { href: "/assets/tax-plan", title: "Данъчен амортизационен план", text: "По категории на ЗКПО, за годината", icon: FileText },
  { href: "/assets/stocktake", title: "Инвентаризация", text: "Проверка на място и протокол", icon: ClipboardCheck },
];

export default async function Assets({ searchParams }: { searchParams: Promise<{ err?: string; run?: string; undone?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const [list, runs, next] = await Promise.all([listAssets(), deprRuns(), nextDeprMonth()]);
  const active = list.filter((a) => !a.disposed_on);
  const cost = active.reduce((s, a) => s + bookCost(a), 0), depr = active.reduce((s, a) => s + a.depr, 0);
  const ml = (y: number, m: number) => `${monthName(m - 1).toLowerCase()} ${y}`;
  const runMsg = sp.run && (() => { const [y, m] = sp.run!.split("-").map(Number); return `Амортизацията за ${ml(y, m)} е начислена.`; })();
  return (
    <>
      <PageHeader title="Дълготрайни активи" subtitle="Машини, техника, коли и обзавеждане, които се ползват повече от година" action={<ButtonLink href="/assets/new"><Plus size={18} />Нов актив</ButtonLink>} />
      <Notice err={sp.err} ok={runMsg || (sp.undone && "Последният месец амортизация е отменен.") || (sp.deleted && "Активът е изтрит.")} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Купени за" value={money(cost)} hint={`${active.length} актива в употреба`} tone="amber" />
        <StatTile label="Амортизирани досега" value={money(depr)} hint="вече са отчетени като разход" tone="rose" />
        <StatTile label="Остатъчна стойност" value={money(cost - depr)} hint="стойност в баланса" tone="emerald" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {list.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма активи. Заведете първия от фактурата за покупка.</p>}
          {list.map((a) => (
            <div key={a.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50/70 md:pr-4">
            <Link href={`/assets/${a.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.name} {a.disposed_on && <Badge tone="slate">Отписан</Badge>}</p>
                <p className="truncate text-sm text-slate-500">{assetCat(a.category).label} · от {shortDate(a.acquired_on)} {a.acquired_on.slice(0, 4)}{a.inventory_no ? ` · ${a.inventory_no}` : ""}</p>
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums">{money(a.disposed_on ? 0 : bookCost(a) - a.depr)}</p>
                <p className="text-xs text-slate-500">{a.disposed_on ? "отписан" : `${money(monthly(a))} на месец`}</p>
              </div>
            </Link>
            <RowMenu label={`Действия за ${a.name}`} actions={assetActions(a)} />
            </div>
          ))}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Calculator size={18} />Месечна амортизация</h2>
            {next ? <>
              <p className="mt-1 text-sm text-slate-600">Разходът за износване се записва всеки месец. Следващ: {ml(next[0], next[1])}.</p>
              <form action={runDepreciationAction} className="mt-3">
                <input type="hidden" name="year" value={next[0]} /><input type="hidden" name="month" value={next[1]} />
                <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Начисли за {ml(next[0], next[1])}</button>
              </form>
            </> : <p className="mt-1 text-sm text-slate-600">Начислена е до текущия месец включително.</p>}
            {runs.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {runs.slice(0, 6).map((r, k) => (
                  <li key={`${r.year}-${r.month}`} className="flex items-center justify-between gap-2 py-2">
                    <span className="text-slate-700">{monthName(r.month - 1)} {r.year}</span>
                    <span className="flex items-center gap-1 tabular-nums">{money(r.total)}{k === 0 && <ConfirmDelete small action={undoDepreciation} fields={{ year: r.year, month: r.month }} label="Отмени" warning="Отмяна на месеца?" />}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-2">
            {LINKS.map((l) => <Link key={l.href} href={l.href} className="flex items-center gap-3 rounded-xl p-3 hover:bg-slate-50"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700"><l.icon size={18} /></span><span className="text-sm"><b className="block">{l.title}</b><span className="text-slate-500">{l.text}</span></span></Link>)}
          </Card>
          <Explain title="Какво е амортизация">
            Когато купите нещо скъпо, което ще ползвате години наред, цената му не е разход само за месеца на покупката. Тя се разпределя по месеци за времето, през което го ползвате. Програмата води две сметки: счетоводна (по полезния живот) и данъчна (по нормите на ЗКПО), защото разликата влиза в годишната данъчна декларация.
          </Explain>
        </div>
      </div>
    </>
  );
}

function assetActions(a: { id: number; name: string; depr: number; tax_depr?: number; disposed_on: string | null; sale_invoice_id?: number | null }): RowAction[] {
  const r: RowAction[] = [
    { label: "Отвори и редактирай", href: `/assets/${a.id}`, icon: "edit" },
    { label: a.disposed_on ? "Отмени отписването" : "Подобрение, продажба или бракуване", href: `/assets/${a.id}`, icon: a.disposed_on ? "undo" : "stock" },
    { label: "Инвентарна книга", href: "/assets/book", icon: "print" },
  ];
  if (a.sale_invoice_id) r.push({ label: "Фактура за продажбата", href: `/invoices/${a.sale_invoice_id}`, icon: "doc" });
  if (!(a.depr > 0 || (a.tax_depr ?? 0) > 0)) r.push({ label: "Изтрий", action: deleteAsset, fields: { id: a.id }, danger: true, confirm: `„${a.name}“ и записите му ще се премахнат.` });
  return r;
}
