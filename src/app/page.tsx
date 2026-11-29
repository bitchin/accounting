import ProcessMap from "@/components/ProcessMap";
import Onboarding from "@/components/Onboarding";
import { isAccountantMode } from "@/lib/access";
import Link from "next/link";
import { Sparkles, ListChecks } from "lucide-react";
import { AlertTriangle, ArrowRight, Camera, CalendarClock, CheckCircle2, Landmark, TrendingDown, TrendingUp, Upload } from "lucide-react";
import { Card, Badge, cx } from "@/components/ui";
import { type Task } from "@/lib/data";
import { thresholdState, VAT_THRESHOLD } from "@/lib/vat-threshold";
import { getCompany, listEmployees, monthlyTurnover, listInvoices, nextDeprMonth, payrollMonth, sickToReport, saldo, vatForMonth, NOW } from "@/lib/queries";

export const dynamic = "force-dynamic";
import { daysLabel, daysLeft, longDate, money, monthName, todayIso } from "@/lib/format";
import { db } from "@/lib/db";
import { dueItems } from "@/lib/recurring";

const toneStyle = {
  urgent: { bar: "bg-rose-500", badge: "red" as const, icon: AlertTriangle, iconCls: "text-rose-600 bg-rose-50" },
  soon: { bar: "bg-amber-400", badge: "amber" as const, icon: CalendarClock, iconCls: "text-amber-700 bg-amber-50" },
  ok: { bar: "bg-sky-400", badge: "sky" as const, icon: CheckCircle2, iconCls: "text-sky-700 bg-sky-50" },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ welcome?: string; steps?: string }> }) {
  const sp = await searchParams;
  const company = await getCompany();
  const [bank, owed, owe, vat, invs, emps, pay, depr, sick] = await Promise.all([saldo("503"), saldo("411"), saldo("401"), vatForMonth(NOW.year, NOW.month), listInvoices(), listEmployees(), payrollMonth(NOW.year, NOW.month), nextDeprMonth(), sickToReport()]);
  const balances = { bank, owedToUs: owed, weOwe: owe ? -owe : 0 };
  const overdue = invs.filter((i) => i.kind === "out" && i.status === "overdue");
  const tasks0: Task[] = [];
  const toPay = invs.filter((i) => i.kind === "in" && i.status !== "paid");
  const starting = emps.filter((e) => !e.notified_at && !e.end_date);
  for (const e of emps.filter((e) => e.end_date && !e.end_notified_at)) {
    const due = new Date(new Date(e.end_date! + "T00:00:00Z").getTime() + 7 * 864e5).toISOString().slice(0, 10);
    tasks0.push({ id: "end" + e.id, title: `Подайте уведомление за напускането на ${e.name.split(" ")[0]}`, due, tone: "urgent",
      why: `Договорът с ${e.name} е прекратен от ${e.end_date!.split("-").reverse().join(".")}. НАП трябва да знае до 7 дни.`, ifNot: "Глоба за фирмата.", action: "Към уведомлението", href: `/employees/${e.id}/notice?kind=end` });
  }
  const tasks: Task[] = tasks0;
  if (!company.vat_registered) {
    const th = thresholdState(await monthlyTurnover(), NOW.date);
    if (th.level !== "ok") tasks.unshift({ id: "vat-threshold", title: th.level === "over" ? "Оборотът надхвърли прага: регистрирайте се по ДДС" : "Наближавате прага за регистрация по ДДС",
      due: th.deadline ?? NOW.date, tone: th.level === "over" ? "urgent" : "soon", amount: th.turnover,
      why: `Оборотът за последните 12 месеца е ${money(th.turnover)} от ${money(VAT_THRESHOLD)}.${th.level === "over" ? " При надвишаване заявлението за регистрация се подава до 7 дни след края на месеца (чл. 96 ЗДДС)." : ""}`,
      ifNot: "Глоба и ДДС, който се дължи от датата на задължителната регистрация, дори да не сте го начислили на клиентите.", action: "Към ДДС", href: "/vat" });
  }
  for (const e of starting) tasks.push({ id: "s" + e.id, title: `Подайте уведомление за ${e.name.split(" ")[0]}`, due: new Date(new Date(e.start_date).getTime() - 864e5).toISOString().slice(0, 10), tone: "urgent",
    why: `${e.name} започва работа на ${e.start_date.split("-").reverse().join(".")}. Държавата трябва да знае за договора, преди да започне.`,
    ifNot: "Глоба за работа без регистриран договор, и за фирмата, и за служителя.", action: "Към уведомлението", href: `/employees/${e.id}/notice` });
  for (const i of overdue) tasks.push({ id: "o" + i.id, title: `${i.party} не е платил`, due: i.due, tone: "urgent", amount: i.net + i.vat - i.paid,
    why: `Фактура ${i.number} за „${i.description}“ трябваше да бъде платена.`, ifNot: "Парите липсват в касата, а ДДС по фактурата вече сте го дължали на държавата.", action: "Виж фактурите", href: "/invoices" });
  if (company.vat_registered && vat.due > 0) tasks.push({ id: "vat", title: `Платете ДДС за ${monthName(NOW.month - 1)}`, due: `${NOW.month === 12 ? NOW.year + 1 : NOW.year}-${String(NOW.month === 12 ? 1 : NOW.month + 1).padStart(2, "0")}-14`, tone: "soon", amount: vat.due,
    why: `Начислили сте ${money(vat.sales)} ДДС по продажбите, а сте платили ${money(vat.purchases)} по покупките. Разликата се внася.`,
    ifNot: "Лихва за всеки просрочен ден, а рискът от проверка расте.", action: "Към ДДС", href: "/vat" });
  if (!pay.approved && pay.lines.length) tasks.push({ id: "pay", title: `Одобрете заплатите за ${monthName(NOW.month - 1)}`, due: new Date(Date.UTC(NOW.year, NOW.month, 0)).toISOString().slice(0, 10), tone: "soon", amount: pay.lines.reduce((s, l) => s + l.net, 0),
    why: "Заплатите са изчислени с отпуските и болничните. Остава да ги одобрите, за да ги преведете и да подготвим декларациите.",
    ifNot: "Служителите не получават заплата навреме, а данъците и осигуровките до 25-о закъсняват.", action: "Прегледай заплатите", href: "/payroll" });
  if (toPay.length) tasks.push({ id: "pay-in", title: `${toPay.length} фактури от доставчици чакат плащане`, due: toPay.map((i) => i.due).sort()[0], tone: "ok", amount: toPay.reduce((s, i) => s + i.net + i.vat - i.paid, 0),
    why: toPay.map((i) => i.party).join(", ") + ".", ifNot: "Доставчиците може да спрат доставките или да начислят лихва.", action: "Плати", href: "/bank/new" });
  for (const l of sick) {
    const [ly, lm] = l.date_to.split("-").map(Number);
    const due = new Date(Date.UTC(ly, lm, 10)).toISOString().slice(0, 10);
    tasks.push({ id: "noi" + l.id, title: `Подайте болничния на ${l.name.split(" ")[0]} в НОИ`, due, tone: due <= NOW.date ? "urgent" : "soon",
      why: `${l.name} е в болничен от ${l.date_from.split("-").reverse().join(".")}. Фирмата подава данните (Приложение 9) в НОИ, за да плати НОИ обезщетението.`,
      ifNot: "Служителят не получава обезщетението от НОИ навреме.", action: "Данни за НОИ", href: `/payroll/noi?id=${l.id}` });
  }
    if (depr) tasks.push({ id: "depr", title: `Начислете амортизацията за ${monthName(depr[1] - 1).toLowerCase()}`, due: new Date(Date.UTC(depr[0], depr[1], 0)).toISOString().slice(0, 10), tone: "ok",
    why: "Всеки месец част от стойността на машините и техниката става разход. Отнема един клик.", ifNot: "Печалбата изглежда по-голяма, отколкото е, и данъкът се смята грешно.", action: "Към активите", href: "/assets" });
  const recDue = await dueItems(await db(), todayIso());
  if (recDue.length) tasks.push({ id: "rec", title: `${recDue.length} повтарящи се ${recDue.length === 1 ? "запис чака" : "записа чакат"} осчетоводяване`, due: recDue[0].date, tone: "soon", amount: recDue.reduce((s, d) => s + d.amount, 0),
    why: [...new Set(recDue.map((d) => d.label))].slice(0, 4).join(", ") + ".", ifNot: "Разходите и приходите за месеца не излизат в отчетите, а фактурите към клиентите закъсняват.", action: "Осчетоводи", href: "/ledger/recurring" });
  tasks.sort((a, b) => (a.tone === "urgent" ? 0 : 1) - (b.tone === "urgent" ? 0 : 1) || a.due.localeCompare(b.due));
  const urgent = tasks.filter((t) => t.tone === "urgent").length;
  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-slate-500">{longDate(todayIso())}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">Добър ден{company.owner ? `, ${company.owner}` : ""}</h1>
        <p className="mt-1 text-slate-600">
          {urgent > 0 ? <>Имате <b className="text-rose-600">{urgent} {urgent === 1 ? "спешна задача" : "спешни задачи"}</b> и {tasks.length - urgent} за следващите седмици.</> : "Всичко е наред тази седмица."}
        </p>
        <Link href="/assistant" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-emerald-50 hover:ring-emerald-200"><Sparkles size={16} className="text-emerald-600" />Попитайте асистента</Link>
      </div>

      <Onboarding welcome={sp.welcome === "1"} force={sp.steps === "1"} />

      <div className="-mx-4 mb-8 flex snap-x gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        <Stat icon={Landmark} label="В банката" value={money(balances.bank)} hint="по счетоводните записи" tone="emerald" />
        <Stat icon={TrendingUp} label="Клиенти ви дължат" value={money(balances.owedToUs)} hint={overdue.length ? `${overdue.length} просрочени фактури` : "няма просрочени"} tone="sky" />
        <Stat icon={TrendingDown} label="Вие дължите" value={money(balances.weOwe)} hint={`${toPay.length} неплатени фактури`} tone="amber" />
      </div>

      <Link href="/simple" className="mb-4 flex items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 p-4 text-white shadow-sm transition hover:from-emerald-700 hover:to-teal-600 md:p-5">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/20"><ListChecks size={22} /></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">Моят месец: качете документите, вижте какво следва</span><span className="block text-sm text-white/85">Опростен изглед за собственика: ДДС, заплати, декларации и срокове на едно място</span></span>
        <ArrowRight size={20} className="shrink-0" />
      </Link>
      <div className="mb-8 grid grid-cols-2 gap-3">
        <Link href="/invoices/scan" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 transition hover:ring-emerald-300 active:scale-[0.98]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700"><Camera size={20} /></span>
          <span className="min-w-0"><span className="block font-semibold leading-tight">Снимай фактура</span><span className="hidden text-sm text-slate-500 sm:block">попълва се сама</span></span>
        </Link>
        <Link href="/bank/import" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 transition hover:ring-emerald-300 active:scale-[0.98]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700"><Upload size={20} /></span>
          <span className="min-w-0"><span className="block font-semibold leading-tight">Качи извлечение</span><span className="hidden text-sm text-slate-500 sm:block">засича плащанията</span></span>
        </Link>
      </div>

      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Какво трябва да направите</h2>
        <span className="text-sm text-slate-500">по срок</span>
      </div>

      <div className="space-y-3">
        {tasks.map((t) => {
          const s = toneStyle[t.tone]; const d = daysLeft(t.due); const Icon = s.icon;
          return (
            <Card key={t.id} className="relative overflow-hidden">
              <span className={cx("absolute inset-y-0 left-0 w-1", s.bar)} />
              <div className="p-4 pl-5 md:flex md:items-center md:gap-6 md:p-5 md:pl-6">
                <div className="flex flex-1 items-start gap-3">
                  <div className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", s.iconCls)}><Icon size={20} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="font-semibold text-slate-900">{t.title}</h3>
                      <Badge tone={s.badge}>{daysLabel(d)}</Badge>
                    </div>
                    {!!t.amount && <p className="mt-1 text-lg font-semibold tabular-nums">{money(t.amount)}</p>}
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{t.why}</p>
                    <details className="group mt-2">
                      <summary className="cursor-pointer list-none text-sm font-medium text-slate-500 hover:text-slate-800">
                        <span className="group-open:hidden">Какво става, ако не го направя?</span>
                        <span className="hidden group-open:inline">Скрий</span>
                      </summary>
                      <p className="mt-2 rounded-lg bg-rose-50/70 px-3 py-2 text-sm text-rose-900">{t.ifNot}</p>
                    </details>
                  </div>
                </div>
                <div className="mt-4 flex justify-end md:mt-0 md:shrink-0">
                  <Link href={t.href} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.98] sm:w-auto">
                    {t.action}<ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      <ProcessMap mode={{ acc: await isAccountantMode().catch(() => true), vat: company.vat_registered }} />
    </>
  );
}

function Stat({ icon: Icon, label, value, hint, tone }: { icon: typeof Landmark; label: string; value: string; hint: string; tone: "emerald" | "sky" | "amber" }) {
  const c = { emerald: "bg-emerald-50 text-emerald-700", sky: "bg-sky-50 text-sky-700", amber: "bg-amber-50 text-amber-700" }[tone];
  return (
    <Card className="min-w-[78%] snap-start p-4 sm:min-w-[45%] md:min-w-0 md:p-5">
      <div className="flex items-center gap-2">
        <span className={cx("grid h-8 w-8 place-items-center rounded-lg", c)}><Icon size={17} /></span>
        <span className="text-sm font-medium text-slate-600">{label}</span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
    </Card>
  );
}
