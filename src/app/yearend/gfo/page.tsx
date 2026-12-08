import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import PrintButton from "@/components/PrintButton";
import { gfo } from "@/lib/gfo";
import { CF_GROUPS, EQ_COLS } from "@/lib/fin-reports";
import { ASSET_CATS } from "@/lib/assets";
import { getCompany, NOW, profitByMonth } from "@/lib/queries";
import MonthBars from "@/components/MonthBars";
import { money } from "@/lib/format";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";
type Row = [string, number, number, ("h" | "s")?];

export default async function Gfo({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const y = Number((await searchParams).y) || NOW.year - 1;
  const [g, c, months] = await Promise.all([gfo(y), getCompany(), profitByMonth()]);
  const { cur, prev, cf, cfPrev, eq, assets } = g;
  const b = cur.balance, p = prev.balance;
  const catLabel = (k: string) => ASSET_CATS.find((x) => x.key === k)?.label ?? k;
  const tot = (v: Record<string, number>) => EQ_COLS.reduce((s, k) => s + v[k.key], 0);
  const head = <div className="mb-3"><p className="text-xs uppercase tracking-wide text-slate-500">{c.name} · ЕИК {c.eik}</p></div>;

  const balAsset: Row[] = [
    ["А. Нетекущи (дълготрайни) активи", b.fixed, p.fixed, "s"],
    ["Б. Текущи активи", b.stock + b.receivables + b.cash, p.stock + p.receivables + p.cash, "s"],
    ["   I. Материални запаси", b.stock, p.stock], ["   II. Вземания", b.receivables, p.receivables], ["   III. Парични средства", b.cash, p.cash],
    ["СУМА НА АКТИВА", b.assets, p.assets, "h"],
  ];
  const balLiab: Row[] = [
    ["А. Собствен капитал", b.equity, p.equity, "s"],
    ["   I. Основен капитал", b.capital, p.capital], ["   II. Резерви", b.reserves, p.reserves],
    ["   III. Натрупана печалба (загуба) от минали години", b.retained, p.retained], ["   IV. Текуща печалба (загуба)", b.current, p.current],
    ["Б. Задължения", b.liabilities, p.liabilities, "s"],
    ["   Към доставчици, персонал, осигуровки и др.", b.payables, p.payables], ["   Данъчни задължения за печалбата", b.taxPayable, p.taxPayable],
    ["СУМА НА ПАСИВА", b.total, p.total, "h"],
  ];
  const E = cur.expenses, Ep = prev.expenses, I = cur.income, Ip = prev.income;
  const opr: Row[] = [
    ["Нетни приходи от продажби", I.sales, Ip.sales], ["Други приходи", I.other, Ip.other], ["Финансови приходи", I.finance, Ip.finance], ["Общо приходи", cur.totalIncome, prev.totalIncome, "s"],
    ["Разходи за материали", -E.materials, -Ep.materials], ["Разходи за външни услуги", -E.services, -Ep.services], ["Разходи за амортизации", -E.depr, -Ep.depr],
    ["Разходи за възнаграждения", -E.salaries, -Ep.salaries], ["Разходи за осигуровки", -E.social, -Ep.social], ["Други разходи", -E.other, -Ep.other], ["Финансови разходи", -E.finance, -Ep.finance],
    ["Общо разходи", -cur.totalExp, -prev.totalExp, "s"],
    ["Счетоводна печалба (загуба) преди данъци", cur.profit, prev.profit, "s"], ["Разходи за данъци от печалбата", -cur.tax, -prev.tax], ["НЕТНА ПЕЧАЛБА (ЗАГУБА)", cur.net, prev.net, "h"],
  ];
  const cfRows: Row[] = [];
  cf.groups.forEach((gr, i) => {
    cfRows.push([gr.label, gr.total, cfPrev.groups[i].total, "s"]);
    gr.items.forEach((it, j) => { if (it.amount || cfPrev.groups[i].items[j].amount) cfRows.push(["   " + it.label, it.amount, cfPrev.groups[i].items[j].amount]); });
  });
  cfRows.push(["Нетно изменение на паричните средства", cf.net, cfPrev.net, "s"], ["Парични средства в началото на периода", cf.opening, cfPrev.opening], ["Парични средства в края на периода", cf.closing, cfPrev.closing, "h"]);

  return (
    <>
      <Link href={`/yearend?y=${y}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900 print:hidden"><ArrowLeft size={16} />Годишно приключване</Link>
      <PageHeader title={`Годишен финансов отчет ${y}`} subtitle="Баланс, отчет за приходите и разходите, паричните потоци, собствения капитал, приложение и декларация" action={<PrintButton word={false} />} />
      <div className="mb-4 flex gap-2 print:hidden">{[NOW.year - 2, NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/yearend/gfo?y=${x}`} className={cx("rounded-xl px-3.5 py-2 text-sm font-medium ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>
      {!cur.closed && <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100 print:hidden">Годината не е приключена, затова цифрите са предварителни. Приключете я от „<Go href={`/yearend?y=${y}`}>Годишно приключване</Go>“, преди да подадете отчета.</p>}
      {!g.hasPrev && <p className="mb-4 rounded-xl bg-sky-50 p-4 text-sm text-sky-900 ring-1 ring-sky-100 print:hidden">За {y - 1} в програмата няма записи, затова сравнителната колона е нулева. Ако имате отчет за предходната година, цифрите ѝ трябва да се въведат като начални салда.</p>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 print:hidden">
        <StatTile tone="emerald" label="Приходи" value={money(cur.totalIncome)} hint={change(cur.totalIncome, prev.totalIncome, g.hasPrev)} />
        <StatTile tone="amber" label="Разходи" value={money(cur.totalExp)} hint={change(cur.totalExp, prev.totalExp, g.hasPrev)} />
        <StatTile tone={cur.net >= 0 ? "emerald" : "rose"} label={cur.net >= 0 ? "Нетна печалба" : "Нетна загуба"} value={money(Math.abs(cur.net))} hint={change(cur.net, prev.net, g.hasPrev)} />
        <StatTile tone="sky" label="Сума на актива" value={money(b.assets)} hint={`собствен капитал ${money(b.equity)}`} />
      </div>
      <Card className="mb-6 p-5 print:hidden"><h2 className="mb-3 text-sm font-semibold text-slate-600">Приходи и разходи по месеци, {y}</h2><MonthBars year={y} months={months} /></Card>
      <div className="space-y-6">
        <Card className="p-5 print:break-after-page print:ring-0">{head}<h2 className="mb-3 text-lg font-semibold">Счетоводен баланс към 31.12.{y}</h2><Tbl y={y} rows={balAsset} /><div className="h-4" /><Tbl y={y} rows={balLiab} />
          {b.assets !== b.total && <p className="mt-3 text-sm text-rose-700">Активът и пасивът се различават с {money(Math.abs(b.assets - b.total))}. Проверете сметките за уточнение (498).</p>}</Card>
        <Card className="p-5 print:break-after-page print:ring-0">{head}<h2 className="mb-3 text-lg font-semibold">Отчет за приходите и разходите за {y}</h2><Tbl y={y} rows={opr} /></Card>
        <Card className="p-5 print:break-after-page print:ring-0">{head}<h2 className="mb-3 text-lg font-semibold">Отчет за паричните потоци за {y} (пряк метод)</h2><Tbl y={y} rows={cfRows} />
          {cf.diff !== 0 && <p className="mt-3 text-sm text-amber-800">Има неразпределена разлика {money(Math.abs(cf.diff))} – вижте „Паричен поток“ в Отчети.</p>}</Card>
        <Card className="overflow-x-auto p-5 print:break-after-page print:ring-0">{head}<h2 className="mb-3 text-lg font-semibold">Отчет за собствения капитал за {y}</h2>
          <table className="w-full whitespace-nowrap text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-4 font-medium">Показател</th>{EQ_COLS.map((k) => <th key={k.key} className="px-2 text-right font-medium">{k.label}</th>)}<th className="pl-2 text-right font-medium">Общо</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{eq.rows.map((r) => <tr key={r.label} className={r.strong ? "font-semibold" : ""}><td className="py-2 pr-4">{r.label}</td>{EQ_COLS.map((k) => <td key={k.key} className="px-2 text-right tabular-nums">{r.v[k.key] ? money(r.v[k.key]) : "–"}</td>)}<td className="pl-2 text-right tabular-nums">{money(tot(r.v))}</td></tr>)}</tbody></table></Card>
        <Card className="space-y-4 p-5 text-sm print:break-after-page print:ring-0">{head}<h2 className="text-lg font-semibold">Приложение към годишния финансов отчет</h2>
          <div><h3 className="font-semibold">1. Обща информация</h3><p className="mt-1 text-slate-700">{c.name}, ЕИК {c.eik}{c.address && `, седалище и адрес на управление: ${c.address}`}. Управител: {c.manager || "—"}. Отчетът е съставен в евро (EUR) към 31.12.{y}. Среден брой персонал към края на годината: {g.staff}. Категория според прагове по ЗСч (ориентир): <b>{g.size.label}</b>.</p></div>
          <div><h3 className="font-semibold">2. Счетоводна политика</h3><p className="mt-1 text-slate-700">Предприятието прилага Закона за счетоводството и Националните счетоводни стандарти. Дълготрайните активи се оценяват по цена на придобиване и се амортизират по линейния метод според срока на полезен живот. Материалните запаси се оценяват по метода, избран в склада. Приходите и разходите се признават по принципа на начисляването. Валутата на отчета е еврото; операциите в друга валута се преоценяват по курса на БНБ.</p></div>
          <div><h3 className="font-semibold">3. Дълготрайни активи – движение през {y}</h3>
            {assets.length === 0 ? <p className="mt-1 text-slate-500">Няма заведени дълготрайни активи.</p> : (
              <div className="mt-2 overflow-x-auto"><table className="w-full whitespace-nowrap text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-3 font-medium">Група</th><th className="px-2 text-right font-medium">Начало</th><th className="px-2 text-right font-medium">Придобити</th><th className="px-2 text-right font-medium">Отписани</th><th className="px-2 text-right font-medium">Край</th><th className="px-2 text-right font-medium">Амортизация</th><th className="pl-2 text-right font-medium">Балансова стойност</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{assets.map((a) => <tr key={a.category}><td className="py-1 pr-3">{catLabel(a.category)}</td><td className="px-2 text-right tabular-nums">{money(a.open)}</td><td className="px-2 text-right tabular-nums">{money(a.added)}</td><td className="px-2 text-right tabular-nums">{money(a.disposed)}</td><td className="px-2 text-right tabular-nums">{money(a.close)}</td><td className="px-2 text-right tabular-nums">{money(a.depClose)}</td><td className="pl-2 text-right font-medium tabular-nums">{money(a.close - a.depClose)}</td></tr>)}</tbody></table></div>)}</div>
          <div><h3 className="font-semibold">4. Данък върху печалбата</h3><p className="mt-1 text-slate-700">Счетоводна печалба (загуба) {money(cur.profit)}, данъчен финансов резултат {money(cur.taxProfit)}, корпоративен данък 10% – {money(cur.tax)}. Данъчните преобразувания са в декларацията по чл. 92 ЗКПО.</p></div>
          <div><h3 className="font-semibold">5. Събития след датата на баланса</h3><p className="mt-1 text-slate-700">Няма съществени събития след 31.12.{y}, които да изискват корекции или оповестяване. <span className="text-slate-500">(Редактирайте при необходимост след разпечатване.)</span></p></div>
        </Card>
        <Card className="space-y-4 p-5 text-sm print:ring-0">{head}<h2 className="text-lg font-semibold">Декларация по чл. 38, ал. 9 от Закона за счетоводството</h2>
          <p className="text-slate-700">Долуподписаният/ата {c.manager || "………………………"}, в качеството си на управител на {c.name}, ЕИК {c.eik}, декларирам, че до най-доброто на моите знания годишният финансов отчет към 31.12.{y} е съставен съгласно приложимите счетоводни стандарти и дава вярно и честно представяне на имущественото и финансовото състояние на предприятието, на финансовия му резултат и на паричните му потоци.</p>
          <p className="text-slate-700">Предприятието е действащо и няма планове или намерения за прекратяване на дейността.</p>
          <div className="flex justify-between pt-8 text-slate-600"><span>Дата: ………………</span><span>Подпис: ………………</span></div></Card>
      </div>
      <div className="mt-6 print:hidden"><Explain title="Какво подавате">Годишният финансов отчет се подава до 30 септември в Търговския регистър (ЕИК) по електронен път с КЕП; за дружествата с ограничена отговорност е нужно и решение на собственика за одобрение. Тази страница подрежда цифрите по образеца – проверката и подписването са от счетоводителя или управителя.</Explain></div>
    </>
  );
}

function change(a: number, b: number, has: boolean) {
  if (!has || b === 0) return "няма сравнение с предходната година";
  const p = Math.round(((a - b) / Math.abs(b)) * 100);
  return `${p >= 0 ? "+" : "−"}${Math.abs(p)}% спрямо предходната година`;
}

function Tbl({ rows, y }: { rows: Row[]; y: number }) {
  return (
    <table className="w-full table-fixed text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Показател</th><th className="w-24 text-right font-medium sm:w-28">{y}</th><th className="w-24 text-right font-medium sm:w-28">{y - 1}</th></tr></thead>
      <tbody>{rows.map(([l, a, b, k], i) => <tr key={i} className={cx("border-t border-slate-100", k && "font-semibold", k === "h" && "bg-slate-50")}><td className="whitespace-pre-wrap break-words py-1.5 pr-2">{l}</td><td className="text-right tabular-nums">{a < 0 ? "−" : ""}{money(Math.abs(a))}</td><td className="text-right tabular-nums text-slate-600">{b < 0 ? "−" : ""}{money(Math.abs(b))}</td></tr>)}</tbody></table>
  );
}
