import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { db } from "@/lib/db";
import { selfInsuredMonth, SELF_RATES } from "@/lib/payroll-ext";
import { markSelfPaid, saveSelfInsured, saveSelfMin } from "@/lib/payroll-ext-actions";
import { NOW } from "@/lib/queries";
import { RATES } from "@/lib/payroll";
import { longDate, money, monthName } from "@/lib/format";
import { input } from "@/lib/styles";
import MonthInput from "@/components/MonthInput";

export const dynamic = "force-dynamic";

const pc = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")}%`;

export default async function SelfInsured({ searchParams }: { searchParams: Promise<{ p?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  let [y, m] = (sp.p ?? "").split("-").map(Number);
  if (!y || !m) { y = NOW.year; m = NOW.month; }
  const p = `${y}-${String(m).padStart(2, "0")}`;
  const { min, people } = await selfInsuredMonth(await db(), y, m);
  const due = new Date(Date.UTC(y, m, 25)).toISOString().slice(0, 10);
  const total = people.filter((x) => x.saved).reduce((t, x) => t + x.x.total, 0);
  return (
    <>
      <Link href={`/payroll?p=${p}`} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Заплати</Link>
      <PageHeader title={`Самоосигуряващи се за ${monthName(m - 1)} ${y}`} subtitle={`Авансови осигуровки върху избран доход. Плащат се до ${longDate(due)}`}
        action={<form className="flex gap-2"><MonthInput name="p" defaultValue={p} aria-label="Месец" className={input + " h-11"} /><button className="h-11 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи</button></form>} />
      <Notice err={sp.err} ok={sp.saved && "Запазено."} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          {people.length === 0 && <Card className="p-5 text-sm text-slate-600">Няма самоосигуряващи се. Отворете служителя (например собственика-управител), натиснете „Редактирай“ и изберете вид договор „Самоосигуряващ се“.</Card>}
          {people.map((x) => (
            <Card key={x.id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{x.name}</h2>
                <div className="flex items-center gap-2">
                  {!x.saved ? <Badge tone="amber">Не е избран доход</Badge> : x.paid_on ? <Badge tone="green">Платено {longDate(x.paid_on)}</Badge> : <Badge tone="amber">За плащане до {longDate(due)}</Badge>}
                  <RowMenu label={`Действия за ${x.name}`} actions={[
                    ...(x.saved ? [{ label: x.paid_on ? "Отмени платено" : "Отбележи като платено", action: markSelfPaid, fields: { p, employee_id: x.id, date: NOW.date }, icon: x.paid_on ? "undo" : "ok" } as RowAction] : []),
                    { label: "Служителят", href: `/employees/${x.id}`, icon: "view" },
                    { label: "Редактирай (вид договор)", href: `/employees/${x.id}/edit`, icon: "edit" },
                  ]} />
                </div>
              </div>
              <form action={saveSelfInsured} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                <input type="hidden" name="p" value={p} /><input type="hidden" name="employee_id" value={x.id} />
                <label className="text-sm">Осигурителен доход за месеца, €<input name="income" inputMode="decimal" defaultValue={((x.income ?? min) / 100).toFixed(2).replace(".", ",")} className={input + " mt-1"} />
                  <span className="mt-1 block text-xs text-slate-500">Между {money(min)} и {money(RATES.maxInsurable)}</span></label>
                <label className="flex h-12 items-center gap-2 text-sm"><input type="checkbox" name="ozm" defaultChecked={!!x.ozm} className="h-5 w-5 rounded" />И за болнични и майчинство (+{pc(SELF_RATES.ozm)})</label>
                <button className="h-12 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800">Запази</button>
              </form>
              <div className="mt-4 space-y-1 rounded-xl bg-slate-50 p-4 text-sm">
                <Row l={`Пенсия (${pc(SELF_RATES.pension)})`} v={x.x.pension} />
                <Row l={`Втора пенсия (${pc(SELF_RATES.dzpo)})`} v={x.x.dzpo} />
                {x.x.ozm > 0 && <Row l={`Болнични и майчинство (${pc(SELF_RATES.ozm)})`} v={x.x.ozm} />}
                <Row l={`Здравна осигуровка (${pc(SELF_RATES.zo)})`} v={x.x.zo} />
                <div className="!mt-2 border-t border-slate-200 pt-2 font-semibold"><Row l="Общо за плащане" v={x.x.total} /></div>
              </div>
              {x.saved && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <form action={markSelfPaid} className="flex gap-2"><input type="hidden" name="p" value={p} /><input type="hidden" name="employee_id" value={x.id} /><input type="hidden" name="date" value={NOW.date} />
                    <button className="h-10 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{x.paid_on ? "Отмени платено" : "Отбележи като платено"}</button></form>
                </div>
              )}
            </Card>
          ))}
          {people.some((x) => x.saved) && (
            <Card className="p-5">
              <p className="text-sm text-slate-600">Общо за {monthName(m - 1)}: <b className="tabular-nums">{money(total)}</b></p>
              <a href={`/payroll/declarations/files?p=${p}&f=self`} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Декларация обр. 1, вид осигурен 12</a>
              <p className="mt-2 text-xs text-slate-500">Самоосигуряващият се подава декларацията като осигурител на себе си, с ЕГН. Попълването на полетата не е сверено с официалната спецификация: проверете файла с програмата на НАП.</p>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Explain title="Какво е това">
            Собственикът на ЕООД, който управлява фирмата без договор за управление, се осигурява сам: избира доход между минималния и максималния и всеки месец до 25-о внася осигуровките. Това са лични плащания, не разход на фирмата, затова не се осчетоводяват тук. След годишната данъчна декларация се прави изравняване. Ставките са примерни за родени след 1959 г. и трябва да се проверят.
          </Explain>
          <Card className="p-5">
            <h2 className="font-semibold">Минимален доход</h2>
            <form action={saveSelfMin} className="mt-3 flex gap-2"><input type="hidden" name="p" value={p} />
              <input name="self_min" inputMode="decimal" defaultValue={(min / 100).toFixed(2).replace(".", ",")} aria-label="Минимален осигурителен доход" className={input + " min-w-0 flex-1"} />
              <button className="h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button></form>
            <p className="mt-2 text-xs text-slate-500">Определя се всяка година със Закона за бюджета на ДОО. Проверете стойността за {y} г.</p>
          </Card>
        </div>
      </div>
    </>
  );
}

const Row = ({ l, v }: { l: string; v: number }) => <div className="flex justify-between gap-3"><span>{l}</span><span className="tabular-nums">{money(v)}</span></div>;
