import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2, Circle, Download, FileText, Landmark, Percent, Users, Wallet } from "lucide-react";
import { Badge, Card, StatTile, cx } from "@/components/ui";
import Uploader from "./Uploader";
import { NOW, getCompany, listInvoices, payrollMonth } from "@/lib/queries";
import { vatMonth } from "@/lib/vat";
import { declarations } from "@/lib/declarations";
import { companyDeadlines } from "@/lib/deadlines";
import { activeCompanyId, db, listCompanies } from "@/lib/db";
import { ensureInbox } from "@/lib/inbox";
import { longDate, money, monthName } from "@/lib/format";
import { guideNeeds } from "@/lib/guide";
import { monthSteps } from "@/lib/month-close";
import { fiscalTotals, type FiscalAmounts } from "@/lib/fiscal";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

const pad = (n: number) => String(n).padStart(2, "0");
const days = (d: string) => Math.round((new Date(d + "T00:00:00Z").getTime() - new Date(NOW.date + "T00:00:00Z").getTime()) / 864e5);
const left = (d: string) => { const n = days(d); return n < 0 ? `просрочено с ${-n} ${-n === 1 ? "ден" : "дни"}` : n === 0 ? "днес" : n === 1 ? "утре" : `след ${n} дни`; };
const tone = (d: string, done: boolean) => (done ? "green" : days(d) < 0 ? "red" : days(d) <= 5 ? "amber" : "slate") as "green" | "red" | "amber" | "slate";

export default async function Simple({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const today = NOW.date;
  // избран месец (?m=2026-11): по подразбиране текущият, но може да се гледа и предишен, докато още се приключва
  const sel = /^(\d{4})-(\d{2})$/.exec((await searchParams).m ?? "");
  const cur = NOW.year * 12 + NOW.month - 1;
  const want = sel ? Number(sel[1]) * 12 + Number(sel[2]) - 1 : cur;
  const k = want > cur || want < cur - 36 ? cur : want;
  const [y, m] = [Math.floor(k / 12), (k % 12) + 1];
  const isCur = k === cur;
  const monthLink = (n: number) => { const yy = Math.floor(n / 12), mm = (n % 12) + 1; return { href: n === cur ? "/simple" : `/simple?m=${yy}-${pad(mm)}`, label: `${monthName(mm - 1)}${yy !== NOW.year ? ` ${yy}` : ""}` }; };
  // месецът за приключване и резултатите: при текущия месец е предишният, при избран минал месец е самият той
  const [py, pm] = !isCur ? [y, m] : m === 1 ? [y - 1, 12] : [y, m - 1];
  const ym = `${y}-${pad(m)}`, pym = `${py}-${pad(pm)}`;
  const cid = await activeCompanyId();
  const entry = listCompanies().find((c) => c.id === cid)!;
  const pg = await db();
  await ensureInbox(pg);
  const [co, inv, pay, pvat, cvat, decl, dl, inbox] = await Promise.all([
    getCompany(), listInvoices(), payrollMonth(y, m), vatMonth(py, pm, today), vatMonth(y, m, today), declarations(py, pm),
    companyDeadlines(entry, today, 10, 45), pg.query<{ n: number }>("select count(*)::int n from inbox_docs where status='pending' and not deleted").then((r) => r.rows[0].n),
  ]);
  const [prevPay, needs, cl] = await Promise.all([payrollMonth(py, pm), guideNeeds(), monthSteps(py, pm)]);
  // отчети от касов апарат за миналия и за текущия месец
  const fis = (await pg.query<{ ym: string; n: number }>(
    "select to_char(date_to,'YYYY-MM') ym, count(*)::int n from fiscal_reports where to_char(date_to,'YYYY-MM') in ($1,$2) group by 1", [pym, ym]).catch(() => ({ rows: [] }))).rows;
  const fisPrev = fis.find((f) => f.ym === pym)?.n ?? 0;
  // оборотът от касовия апарат за избрания месец (без продажбите по фактури с касов бон, те са сред фактурите)
  const fisMonth = (await pg.query<{ amounts: FiscalAmounts }>("select amounts from fiscal_reports where to_char(date_to,'YYYY-MM')=$1", [ym]).catch(() => ({ rows: [] }))).rows
    .map((r) => fiscalTotals({ ...r.amounts, invoicedBase: r.amounts.invoicedBase ?? 0, invoicedVat: r.amounts.invoicedVat ?? 0 }));
  const fisBase = fisMonth.reduce((s, x) => s + x.base, 0);
  const month = inv.filter((i) => i.date.startsWith(ym));
  const sales = month.filter((i) => i.kind === "out"), buys = month.filter((i) => i.kind === "in");
  const sum = (l: typeof inv) => l.reduce((s, i) => s + i.net, 0);
  const staff = pay.lines;
  const vatAmt = pvat.payable - pvat.refundable;
  const next = dl.filter((d) => !d.done && d.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const overdue = dl.filter((d) => !d.done && d.date < today);

  const steps = [
    { n: 1, title: "Качете документите", done: month.length > 0, text: month.length ? `${month.length} документа за ${monthName(m - 1)}` : "Още няма документи за месеца" },
    { n: 2, title: "Отбележете отсъствията", done: pay.approved, text: staff.length ? (pay.approved ? "Заплатите са одобрени" : `${staff.length} служители, заплатите чакат одобрение`) : "Нямате служители" },
    { n: 3, title: "Подайте и платете", done: (!co.vat_registered || (pvat.closed && (vatAmt <= 0 || pvat.paid >= vatAmt))) && (!prevPay.lines.length || !!prevPay.paidOn), text: "ДДС до 14-о, заплатите до 25-о" },
  ];

  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-slate-500">{longDate(today)}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">{co.name || "Моята фирма"} · {monthName(m - 1)}{y !== NOW.year ? ` ${y}` : ""}</h1>
        <nav aria-label="Месец" className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
          {[k - 2, k - 1, k, k + 1].filter((n) => n <= cur).map((n) => {
            const l = monthLink(n);
            return <Link key={n} href={l.href} className={cx("rounded-lg px-3 py-1.5 font-medium ring-1", n === k ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{l.label}{n === cur ? " (текущ)" : ""}</Link>;
          })}
          {!isCur && <span className="ml-1 text-slate-500">Гледате минал месец.</span>}
          {isCur && Number(today.slice(8)) <= 14 && <Link href={monthLink(cur - 1).href} className="ml-1 text-sky-700 underline">Приключвате {monthName(((cur - 1) % 12))}? Вижте го тук</Link>}
        </nav>
        <p className="mt-1 text-slate-600">Всеки месец има две неща: първо приключвате изминалия месец стъпка по стъпка, а през текущия само качвате документите и отбелязвате отсъствията. ДДС, заплатите и осигуровките програмата смята сама.</p>
      </div>

      <MonthCard cl={cl} py={py} pm={pm} />

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{isCur ? "Текущият месец" : "Избраният месец"} · {monthName(m - 1)}</h2>
      <ol className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className={cx("flex items-start gap-3 rounded-2xl p-4 ring-1", s.done ? "bg-emerald-50 ring-emerald-100" : "bg-white ring-slate-200")}>
            {s.done ? <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-emerald-600" /> : <Circle size={22} className="mt-0.5 shrink-0 text-slate-300" />}
            <span><span className="block font-semibold">{s.n}. {s.title}</span><span className="block text-sm text-slate-600">{s.text}</span></span>
          </li>
        ))}
      </ol>

      <Card className="relative mb-8 overflow-hidden p-5 md:p-6">
        <span className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-emerald-400 via-sky-400 to-violet-400" />
        <h2 className="text-lg font-semibold">Пътеводител: какво трябва от вас</h2>
        <p className="mt-0.5 text-sm text-slate-600">{needs.length ? "За да върви счетоводството, програмата има нужда от тези неща. Най-спешните са най-горе." : "Нищо не чака от вас. Програмата ще ви каже, когато трябва нещо."}</p>
        {needs.length > 0 && (
          <ul className="mt-4 space-y-2">
            {needs.map((n) => (
              <li key={n.key} className={cx("flex flex-wrap items-center gap-3 rounded-xl p-3 ring-1 sm:flex-nowrap", n.level === "urgent" ? "bg-rose-50 ring-rose-100" : n.level === "soon" ? "bg-amber-50/70 ring-amber-100" : "bg-slate-50 ring-slate-200")}>
                <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", n.level === "urgent" ? "bg-rose-500" : n.level === "soon" ? "bg-amber-500" : "bg-slate-400")} />
                <span className="min-w-0 flex-1 basis-56"><span className="block font-medium">{n.title}</span><span className="block text-sm text-slate-600">{n.why}</span></span>
                {n.due ? <Badge tone={tone(n.due, false)}>до {n.due.split("-").reverse().slice(0, 2).join(".")} · {left(n.due)}</Badge> : n.level === "setup" ? <Badge tone="slate">еднократно</Badge> : null}
                <Link href={n.href} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800">{n.action}<ArrowRight size={14} /></Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {overdue.length > 0 && (
        <Card className="mb-6 border-l-4 border-rose-500 p-4">
          <p className="font-semibold text-rose-800">Пропуснати срокове</p>
          <ul className="mt-2 space-y-1 text-sm">{overdue.map((d, i) => <li key={i}><Link href={d.href} className="text-rose-800 underline">{d.title}</Link> · {longDate(d.date)}</li>)}</ul>
        </Card>
      )}

      <Section n={1} tone="sky" icon={FileText} title="Документи за месеца" text="Качете фактурите, които сте издали и получили: PDF или снимка. Програмата ги разчита и записва като приход или разход.">
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
          <StatTile tone="emerald" label="Продажби" value={money(sum(sales) + fisBase)} hint={fisMonth.length ? `${sales.length} фактури ${money(sum(sales))} + касов апарат ${money(fisBase)}, без ДДС` : `${sales.length} документа, без ДДС`} href={fisMonth.length && !sales.length ? "/vat/fiscal" : "/invoices?tab=out"} />
          <StatTile tone="amber" label="Покупки" value={money(sum(buys))} hint={`${buys.length} документа, без ДДС`} href="/invoices?tab=in" />
          <div className="col-span-2 md:col-span-1"><StatTile tone="sky" label="При счетоводителя" value={String(inbox)} hint={inbox ? "документа чакат преглед" : "няма чакащи документи"} href="/inbox" /></div>
        </div>
        <Uploader />
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-violet-50 p-3 text-sm ring-1 ring-violet-100">
          <span className="min-w-0 flex-1"><b>Продажби през касов апарат.</b> {fisPrev ? `Отчетът за ${monthName(pm - 1)} е въведен.` : `Въведете месечния (периодичен) отчет за ${monthName(pm - 1)}, за да влезе оборотът в ДДС. Може и да го качите горе като снимка.`}</span>
          <Link href="/vat/fiscal" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-3 font-semibold text-white hover:bg-violet-700">{fisPrev ? "Отчети от касов апарат" : "Въведи оборота"}<ArrowRight size={15} /></Link>
        </div>
        <p className="mt-3 text-sm text-slate-600"><b>Какво следва:</b> на фактурите от клиенти следим кой е платил; неплатените излизат в „<Go href="/debtors">Длъжници</Go>“. Покупките влизат в ДДС за месеца. Плащанията от банката се засичат с фактурите, ако <Link href="/bank/import" className="text-sky-700 underline">качите извлечението</Link>.</p>
      </Section>

      <Section id="people" n={2} tone="violet" icon={Users} title="Служители през месеца" text="Програмата приема, че всички са били на работа всеки работен ден. Отбележете само отпуските, болничните и неплатения отпуск.">
        {staff.length === 0 ? (
          <p className="text-sm text-slate-600">Нямате назначени служители. <Link href="/employees/new" className="font-medium text-violet-700 underline">Назначете служител</Link>, когато ви потрябва.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-2 py-2">Служител</th><th className="px-2 py-2 text-right">На работа</th><th className="px-2 py-2 text-right">Отпуск</th><th className="px-2 py-2 text-right">Болничен</th><th className="px-2 py-2 text-right">Неплатен</th><th className="px-2 py-2" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {staff.map((l) => (
                    <tr key={l.id}>
                      <td className="px-2 py-2.5 font-medium">{l.name}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{l.worked} от {l.workdays} дни</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{l.paidLeave || "—"}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{l.sick || "—"}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{l.unpaid || "—"}</td>
                      <td className="px-2 py-2.5 text-right"><Link href={`/employees/${l.id}#leaves`} className="whitespace-nowrap text-violet-700 hover:underline">Отпуск или болничен</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {pay.approved
                ? <Badge tone="green">Заплатите за {monthName(m - 1)} са одобрени{pay.paidOn ? " и платени" : ""}</Badge>
                : <Link href={`/payroll?p=${ym}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"><Wallet size={18} />Всичко е вярно, изчисли заплатите</Link>}
              <Link href={`/payroll/timesheet?p=${ym}`} className="text-sm text-violet-700 underline">Часове и смени (табел)</Link>
            </div>
            <p className="mt-3 text-sm text-slate-600"><b>Какво следва:</b> одобрявате заплатите в края на месеца и ги превеждате (програмата прави банков файл). До 25-о на следващия месец се подават Декларации 1 и 6 и се плащат осигуровките и данъкът.</p>
          </>
        )}
      </Section>

      <Section n={3} tone="rose" icon={Percent} title="Резултатът и какво да подадете" text="Програмата смята данъците от документите и заплатите. Вижте сумите, свалете файловете за НАП и платежните.">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {co.vat_registered ? (
            <Result title={`ДДС за ${monthName(pm - 1)}`} due={pvat.dueDate} done={pvat.closed && (vatAmt <= 0 || pvat.paid >= vatAmt)}
              amount={vatAmt > 0 ? <>За плащане <b>{money(vatAmt)}</b></> : vatAmt < 0 ? <>За възстановяване <b>{money(-vatAmt)}</b></> : <>Няма ДДС за плащане</>}
              steps={[
                pvat.closed ? "Месецът е приключен." : "Прегледайте дневниците и натиснете „Приключи месеца“.",
                "Подайте декларацията, дневниците и VIES в портала на НАП (с ПИК или електронен подпис).",
                vatAmt > 0 ? (pvat.paid >= vatAmt ? "ДДС е платен." : `Платете ${money(vatAmt)} по сметката на НАП.`) : "Няма какво да плащате.",
              ]}
              links={[
                { href: `/vat?p=${pym}`, label: "Виж декларацията", icon: FileText, primary: true },
                { href: `/vat/files?y=${py}&m=${pm}`, label: "Файлове за НАП", icon: Download, external: true },
                ...(vatAmt > 0 ? [{ href: `/taxes/payment-order?what=vat&y=${py}&m=${pm}`, label: "Платежно", icon: Landmark }] : []),
              ]}
              note={!isCur ? undefined : `Досега за ${monthName(m - 1)}: ${cvat.payable - cvat.refundable >= 0 ? `около ${money(cvat.payable - cvat.refundable)} за плащане` : `около ${money(cvat.refundable - cvat.payable)} за възстановяване`} до 14-о следващия месец.`} />
          ) : (
            <Result title="ДДС" done amount={<>Фирмата не е регистрирана по ДДС</>} steps={["Не подавате ДДС декларации. Следете оборота: при над прага за регистрация програмата ще ви предупреди."]} links={[{ href: "/settings", label: "Данни за фирмата", icon: FileText }]} />
          )}
          {prevPay.lines.length > 0 ? (
            <Result title={`Осигуровки и данък за ${monthName(pm - 1)}`} due={decl.due} done={!!prevPay.paidOn}
              amount={<>За плащане <b>{money(decl.total)}</b></>}
              steps={[
                prevPay.approved ? "Заплатите са одобрени." : "Одобрете заплатите за месеца.",
                "Подайте Декларация 1 и Декларация 6 в портала на НАП.",
                prevPay.paidOn ? "Платено." : `Платете ${money(decl.total)} (осигуровки и данък) с отделни платежни.`,
              ]}
              links={[
                { href: `/payroll/declarations?p=${pym}`, label: "Декларации 1 и 6", icon: FileText, primary: true },
                { href: `/taxes/payment-order?what=payroll&y=${py}&m=${pm}`, label: "Платежни", icon: Landmark },
              ]} />
          ) : (
            <Result title="Заплати" done amount={<>Няма заплати за {monthName(pm - 1)}</>} steps={["Няма какво да подавате за заплати този месец."]} links={[]} />
          )}
        </div>
      </Section>

      <Section n={4} tone="amber" icon={CalendarClock} title="Следващите срокове" text="Всичко, което предстои за фирмата. Натиснете срока, за да отидете направо там.">
        {next.length === 0 ? <p className="text-sm text-slate-600">Няма срокове в следващите 45 дни.</p> : (
          <ul className="divide-y divide-slate-100">
            {next.map((d, i) => (
              <li key={i}>
                <Link href={d.href} className="flex items-center gap-3 py-3 hover:text-amber-800">
                  <span className="w-20 shrink-0 text-sm font-semibold tabular-nums">{d.date.split("-").reverse().slice(0, 2).join(".")}</span>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{d.title}</span><span className="block text-sm text-slate-500">{d.detail}</span></span>
                  <Badge tone={tone(d.date, d.done)}>{left(d.date)}</Badge>
                  <ArrowRight size={16} className="hidden shrink-0 text-slate-400 sm:block" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-slate-500">Сроковете може да получавате и в календара на телефона: <Link href="/firm" className="underline">Счетоводна кантора → календар</Link>.</p>
      </Section>

      <p className="mt-8 text-center text-sm text-slate-500">Нужно ви е нещо повече? <Link href="/more" className="font-medium text-emerald-700 underline">Всички функции</Link></p>
    </>
  );
}

const TONES = {
  sky: { bar: "from-sky-400 to-cyan-400", badge: "bg-sky-500", icon: "bg-sky-50 text-sky-700" },
  violet: { bar: "from-violet-400 to-fuchsia-400", badge: "bg-violet-500", icon: "bg-violet-50 text-violet-700" },
  rose: { bar: "from-rose-400 to-pink-400", badge: "bg-rose-500", icon: "bg-rose-50 text-rose-700" },
  amber: { bar: "from-amber-400 to-orange-400", badge: "bg-amber-500", icon: "bg-amber-50 text-amber-700" },
};

function Section({ id, n, tone, icon: Icon, title, text, children }: { id?: string; n: number; tone: keyof typeof TONES; icon: typeof FileText; title: string; text: string; children: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <Card id={id} className="relative mb-6 scroll-mt-20 overflow-hidden p-5 md:p-6">
      <span className={cx("absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r", t.bar)} />
      <div className="mb-4 flex items-start gap-3">
        <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", t.icon)}><Icon size={20} /></span>
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><span className={cx("grid h-6 w-6 place-items-center rounded-full text-xs text-white", t.badge)}>{n}</span>{title}</h2>
          <p className="mt-0.5 text-sm text-slate-600">{text}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

function Result({ title, due, done, amount, steps, links, note }: {
  title: string; due?: string; done: boolean; amount: React.ReactNode; steps: string[];
  links: { href: string; label: string; icon: typeof FileText; primary?: boolean; external?: boolean }[]; note?: string;
}) {
  return (
    <div className={cx("rounded-2xl p-4 ring-1", done ? "bg-emerald-50/60 ring-emerald-100" : "bg-slate-50 ring-slate-200")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{title}</p>
        {due && <Badge tone={tone(due, done)}>{done ? "готово" : `до ${due.split("-").reverse().slice(0, 2).join(".")} · ${left(due)}`}</Badge>}
      </div>
      <p className="mt-2 text-lg tabular-nums">{amount}</p>
      <ol className="mt-3 space-y-1.5 text-sm text-slate-700">
        {steps.map((s, i) => <li key={i} className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-xs font-semibold ring-1 ring-slate-200">{i + 1}</span>{s}</li>)}
      </ol>
      {links.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {links.map((l) => {
            const cls = cx("inline-flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold", l.primary ? "bg-slate-900 text-white hover:bg-slate-800" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50");
            return l.external ? <a key={l.href} href={l.href} className={cls}><l.icon size={16} />{l.label}</a> : <Link key={l.href} href={l.href} className={cls}><l.icon size={16} />{l.label}</Link>;
          })}
        </div>
      )}
      {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

type Cl = Awaited<ReturnType<typeof monthSteps>>;
function MonthCard({ cl, py, pm }: { cl: Cl; py: number; pm: number }) {
  const steps = cl.steps.filter((s) => s.status !== "na");
  const done = steps.filter((s) => s.status === "done").length;
  const next = steps.find((s) => s.status !== "done");
  const href = `/month?p=${py}-${pad(pm)}`;
  return (
    <Card className="relative mb-8 overflow-hidden p-5 md:p-6">
      <span className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-slate-700 to-emerald-400" />
      <p className="text-sm font-medium text-slate-500">Приключване на изминалия месец · {monthName(pm - 1)} {py}</p>
      <h2 className="mt-1 text-lg font-semibold">{cl.locked ? "Месецът е приключен и заключен" : next ? next.question : "Всичко е готово, остава да заключите месеца"}</h2>
      <div className="mt-3 flex gap-1.5">{steps.map((s) => <span key={s.key} title={s.title} className={cx("h-2.5 flex-1 rounded-full", s.status === "done" ? "bg-emerald-500" : s.status === "warn" ? "bg-amber-400" : "bg-slate-200")} />)}</div>
      <p className="mt-2 text-sm text-slate-600">{done} от {steps.length} стъпки са готови{next && !cl.locked ? ` · следва: ${next.title.toLowerCase()}` : ""}. Водим ви стъпка по стъпка, за да не пропуснете нищо.</p>
      {!cl.locked && <Link href={href} className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800">{done === 0 ? "Започни приключването" : "Продължи приключването"}<ArrowRight size={18} /></Link>}
    </Card>
  );
}
