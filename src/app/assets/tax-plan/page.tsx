import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { getCompany, listAssets, NOW } from "@/lib/queries";
import { assetCat, mi, taxRateLabel, taxTarget, totalCost } from "@/lib/assets";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";
const ORDER = ["I", "II", "III", "IV", "V", "VI", "VII", "—"];
const CAT_NAME: Record<string, string> = {
  I: "Масивни сгради, съоръжения, предавателни устройства", II: "Машини, производствено оборудване, апаратура", III: "Транспортни средства без автомобили",
  IV: "Компютри, периферия, софтуер, мобилни телефони", V: "Автомобили", VI: "Активи с ограничен срок на ползване", VII: "Всички останали", "—": "Неамортизируеми за данъчни цели",
};

export default async function TaxPlan({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const y = Number((await searchParams).y) || NOW.year;
  const [all, company] = await Promise.all([listAssets(), getCompany()]);
  const endY = mi(y, 12), endPrev = mi(y - 1, 12);
  const rows = all.filter((a) => a.acquired_on <= `${y}-12-31` && (!a.disposed_on || a.disposed_on >= `${y}-01-01`)).map((a) => {
    const value = totalCost(a, endY), before = taxTarget(a, endPrev), after = taxTarget(a, endY);
    return { a, cat: assetCat(a.category).tax, value, before, year: after - before, after, rest: a.disposed_on && a.disposed_on <= `${y}-12-31` ? 0 : value - after };
  });
  const groups = ORDER.map((c) => ({ c, rows: rows.filter((r) => r.cat === c) })).filter((g) => g.rows.length);
  const sum = (rs: typeof rows, k: "value" | "before" | "year" | "after" | "rest") => rs.reduce((s, r) => s + r[k], 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/assets" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Дълготрайни активи</Link>
        <div className="flex items-center gap-2">
          {[NOW.year - 1, NOW.year, NOW.year + 1].map((x) => <Link key={x} href={`/assets/tax-plan?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}
          <PrintButton word={false} />
        </div>
      </div>
      <div className="print-sheet rounded-2xl bg-white p-5 ring-1 ring-slate-200 md:p-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Данъчен амортизационен план (чл. 55 ЗКПО)</p><h1 className="text-xl font-semibold">{y} година</h1></div>
          <p className="text-right text-sm"><b>{company.name}</b><br />ЕИК {company.eik}</p>
        </div>
        {groups.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Няма активи за тази година.</p>}
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-xs tabular-nums md:text-sm [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5">
            <thead><tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="font-medium">Инв. №</th><th className="font-medium">Актив</th><th className="font-medium">От</th><th className="text-right font-medium">Норма</th>
              <th className="text-right font-medium">Данъчна стойност</th><th className="text-right font-medium">Натрупана в началото</th><th className="text-right font-medium">За {y}</th><th className="text-right font-medium">Натрупана в края</th><th className="text-right font-medium">Данъчна ст-ст в края</th>
            </tr></thead>
            {groups.map((g) => (
              <tbody key={g.c} className="divide-y divide-slate-100">
                <tr className="bg-slate-50"><td colSpan={9} className="font-semibold">Категория {g.c} · {CAT_NAME[g.c]}</td></tr>
                {g.rows.map((r) => (
                  <tr key={r.a.id}>
                    <td>{r.a.inventory_no || "—"}</td><td className="max-w-[16rem] truncate">{r.a.name}{r.a.disposed_on ? <span className="text-slate-500"> · отписан {shortDate(r.a.disposed_on)}</span> : ""}</td><td>{shortDate(r.a.acquired_on)} {r.a.acquired_on.slice(0, 4)}</td>
                    <td className="text-right">{g.c === "—" ? "—" : taxRateLabel(r.a)}</td><td className="text-right">{money(r.value)}</td><td className="text-right">{money(r.before)}</td><td className="text-right font-medium">{money(r.year)}</td><td className="text-right">{money(r.after)}</td><td className="text-right">{money(r.rest)}</td>
                  </tr>
                ))}
                <tr className="font-semibold"><td colSpan={4}>Общо категория {g.c}</td><td className="text-right">{money(sum(g.rows, "value"))}</td><td className="text-right">{money(sum(g.rows, "before"))}</td><td className="text-right">{money(sum(g.rows, "year"))}</td><td className="text-right">{money(sum(g.rows, "after"))}</td><td className="text-right">{money(sum(g.rows, "rest"))}</td></tr>
              </tbody>
            ))}
            {groups.length > 0 && <tfoot><tr className="border-t-2 border-slate-300 font-semibold"><td colSpan={4}>Общо</td><td className="text-right">{money(sum(rows, "value"))}</td><td className="text-right">{money(sum(rows, "before"))}</td><td className="text-right">{money(sum(rows, "year"))}</td><td className="text-right">{money(sum(rows, "after"))}</td><td className="text-right">{money(sum(rows, "rest"))}</td></tr></tfoot>}
          </table>
        </div>
        <p className="mt-4 text-xs text-slate-500">Сумите са по плана (месечно, от месеца след въвеждането в употреба). Данъчната амортизация за годината намалява финансовия резултат в декларацията по ЗКПО. {y >= NOW.year ? "Цифрите за текущата и следващата година са прогноза." : ""}</p>
      </div>
    </>
  );
}
