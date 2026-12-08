import Link from "next/link";
import { ArrowLeft, Landmark, Users } from "lucide-react";
import { Badge, Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import ConfirmDelete from "@/components/ConfirmDelete";
import DateInput from "@/components/DateInput";
import { NOW } from "@/lib/queries";
import { docLabel } from "@/lib/ledger";
import { sourceHref } from "@/lib/ledger-links";
import { moneyAccounts, partyLedgerLines, partyRecon, recentMoves, unassignedPartyLines, type PartyRecon } from "@/lib/acc-tools";
import { deleteBankRecon, deleteConfirm, saveBankRecon, saveConfirm } from "@/lib/acc-tools-actions";
import { input } from "@/lib/styles";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
type SP = { tab?: string; asof?: string; p?: string; acc?: string; diff?: string; err?: string; ok?: string };
const dmy = (d: string) => d.split("-").reverse().join(".");
const m = (c: number) => (c ? money(c) : "—");

export default async function Recon({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = sp.tab === "bank" ? "bank" : "parties";
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? "") ? sp.asof! : NOW.date;
  return (
    <>
      <Link href="/ledger/tools" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Инструменти</Link>
      <PageHeader title="Сверки" subtitle="Счетоводството срещу документите, банката и контрагентите" />
      <Notice err={sp.err} ok={sp.ok} />
      <div className="-mx-4 mb-5 overflow-x-auto px-4"><div className="inline-flex rounded-xl bg-slate-200/60 p-1">
        <Link href={`/ledger/recon?tab=parties&asof=${asOf}`} className={cx("inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium", tab === "parties" ? "bg-white shadow-sm" : "text-slate-600")}><Users size={16} />Клиенти и доставчици</Link>
        <Link href={`/ledger/recon?tab=bank&asof=${asOf}`} className={cx("inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium", tab === "bank" ? "bg-white shadow-sm" : "text-slate-600")}><Landmark size={16} />Банка и каса</Link>
      </div></div>
      <form className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <input type="hidden" name="tab" value={tab} />
        <label className="text-sm">Към дата<DateInput name="asof" defaultValue={asOf} className={input + " mt-1 h-11 w-44"} /></label>
        <button className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800">Покажи</button>
        <span className="text-xs text-slate-500">Бързо: <a className="underline" href={`?tab=${tab}&asof=${Number(asOf.slice(0, 4)) - 1}-12-31`}>31.12.{Number(asOf.slice(0, 4)) - 1}</a></span>
      </form>
      {tab === "parties" ? <Parties asOf={asOf} sel={sp.p} /> : <Bank asOf={asOf} sel={sp.acc} diff={Number(sp.diff) || 0} />}
    </>
  );
}

async function Parties({ asOf, sel }: { asOf: string; sel?: string }) {
  const { list, noParty } = await partyRecon(asOf);
  const diff = (r: PartyRecon) => r.docRec !== r.ledRec || r.docPay !== r.ledPay;
  const bad = list.filter(diff);
  const chosen = sel && sel !== "none" ? list.find((r) => r.id === Number(sel)) : undefined;
  const back = `/ledger/recon?tab=parties&asof=${asOf}${sel ? `&p=${sel}` : ""}`;
  const status = (r: PartyRecon) => {
    const c = r.confirm;
    if (!c || c.as_of !== asOf) return <Badge>не е изпратено</Badge>;
    if (c.answer === "agree") return <Badge tone="green">потвърдено</Badge>;
    if (c.answer === "disagree") return <Badge tone="red">несъгласие{c.their_amount != null ? `: ${money(c.their_amount)}` : ""}</Badge>;
    return <Badge tone="amber">изпратено{c.sent_on ? ` ${dmy(c.sent_on)}` : ""}</Badge>;
  };
  const actions = (r: PartyRecon): RowAction[] => [
    { label: "Редове по 411/401", href: `${`/ledger/recon?tab=parties&asof=${asOf}`}&p=${r.id}#detail`, icon: "view", primary: true },
    { label: "Потвърдително писмо", href: `/parties/${r.id}/statement?asof=${asOf}&letter=1`, icon: "print" },
    { label: "Справка по контрагента", href: `/parties/${r.id}/statement?asof=${asOf}`, icon: "doc" },
  ];
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Контрагенти със салдо" value={list.length} tone="sky" />
        <StatTile label="С разлика" value={bad.length} tone={bad.length ? "rose" : "emerald"} />
        <StatTile label="Потвърдени" value={list.filter((r) => r.confirm?.as_of === asOf && r.confirm.answer === "agree").length} tone="emerald" />
        <StatTile label="411 / 401 без контрагент" value={`${m(noParty.rec)} / ${m(noParty.pay)}`} tone="amber" href={`/ledger/recon?tab=parties&asof=${asOf}&p=none#detail`} />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[860px] whitespace-nowrap text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-3 py-3">Контрагент</th><th className="px-3 py-3 text-right">Вземане по фактури</th><th className="px-3 py-3 text-right">Салдо 411</th>
            <th className="px-3 py-3 text-right">Задължение по фактури</th><th className="px-3 py-3 text-right">Салдо 401</th><th className="px-3 py-3">Потвърждение</th><th className="px-2 py-3"><span className="sr-only">Действия</span></th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {list.map((r) => (
              <tr key={r.id} className={cx("hover:bg-slate-50", diff(r) && "bg-rose-50/40")}>
                <td className="max-w-[260px] truncate px-3 py-2.5 font-medium">{r.name}{diff(r) && <span className="ml-2 align-middle"><Badge tone="red">разлика</Badge></span>}</td>
                <td className="px-3 py-2.5 text-right">{m(r.docRec)}</td>
                <td className={cx("px-3 py-2.5 text-right", r.docRec !== r.ledRec && "font-semibold text-rose-700")}>{m(r.ledRec)}</td>
                <td className="px-3 py-2.5 text-right">{m(r.docPay)}</td>
                <td className={cx("px-3 py-2.5 text-right", r.docPay !== r.ledPay && "font-semibold text-rose-700")}>{m(r.ledPay)}</td>
                <td className="px-3 py-2.5">{status(r)}</td>
                <td className="px-2 py-1.5"><RowMenu label={`Действия за ${r.name}`} actions={actions(r)} /></td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Няма контрагенти със салдо към {dmy(asOf)}.</td></tr>}
          </tbody>
        </table>
      </Card>
      {sel === "none" && <Unassigned asOf={asOf} />}
      {chosen && <PartyDetail r={chosen} asOf={asOf} back={back} />}
      <div className="mt-6">
        <Explain title="Какво сравнява сверката">
          За всеки клиент и доставчик програмата смята колко е неплатено по фактурите (минус плащанията и прихващанията) и го сравнява със салдото по сметки 411 и 401. Разлика има, когато има ръчен запис по 411 или 401, аванс без фактура или запис, направен извън документа. Изпратете <b>потвърдително писмо</b> и запишете отговора: при годишното приключване одиторът и НАП могат да поискат сверките.
        </Explain>
      </div>
    </>
  );
}

async function PartyDetail({ r, asOf, back }: { r: PartyRecon; asOf: string; back: string }) {
  const lines = await partyLedgerLines(r.id, asOf);
  const c = r.confirm?.as_of === asOf ? r.confirm : null;
  return (
    <div id="detail" className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
      <Card className="overflow-x-auto p-5">
        <h2 className="font-semibold">{r.name}: редове по 411 и 401 до {dmy(asOf)}</h2>
        <table className="mt-3 w-full whitespace-nowrap text-sm tabular-nums">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Дата</th><th className="py-2">Документ</th><th className="py-2">Сметка</th><th className="py-2 text-right">Дебит</th><th className="py-2 text-right">Кредит</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={i}><td className="py-1.5">{dmy(l.date)}</td>
                <td className="max-w-[360px] break-words py-1.5"><Link href={sourceHref(l.doc_type, l.doc_id, l.entry_id)} className="hover:underline">{docLabel(l.doc_type)}</Link> · {l.description}</td>
                <td className="py-1.5 font-mono">{l.account}</td><td className="py-1.5 text-right">{l.debit ? money(l.debit) : ""}</td><td className="py-1.5 text-right">{l.credit ? money(l.credit) : ""}</td></tr>
            ))}
            {!lines.length && <tr><td colSpan={5} className="py-4 text-center text-slate-500">Няма редове по 411/401 за този контрагент.</td></tr>}
          </tbody>
        </table>
        {(r.docRec !== r.ledRec || r.docPay !== r.ledPay) && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">
          Разлика: {r.docRec !== r.ledRec && <>вземане {money(r.ledRec - r.docRec)} (411 − фактури)</>}{r.docRec !== r.ledRec && r.docPay !== r.ledPay && "; "}{r.docPay !== r.ledPay && <>задължение {money(r.ledPay - r.docPay)} (401 − фактури)</>}. Търсете ред без фактура (ръчен запис, аванс) или ръчен запис по 411/401 без избран контрагент.
        </p>}
      </Card>
      <Card className="p-5">
        <h2 className="font-semibold">Потвърждение на салдото</h2>
        <p className="mt-1 text-sm text-slate-600">Към {dmy(asOf)}: вземане {money(r.ledRec)}, задължение {money(r.ledPay)}.</p>
        <Link href={`/parties/${r.id}/statement?asof=${asOf}&letter=1`} className="mt-3 inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Отвори писмото за печат</Link>
        <form action={saveConfirm} className="mt-4 space-y-3">
          <input type="hidden" name="party_id" value={r.id} /><input type="hidden" name="as_of" value={asOf} /><input type="hidden" name="back" value={back} />
          <input type="hidden" name="receivable" value={r.ledRec} /><input type="hidden" name="payable" value={r.ledPay} />
          <label className="block text-sm">Изпратено на<DateInput name="sent_on" defaultValue={c?.sent_on ?? NOW.date} className={input + " mt-1 h-11"} /></label>
          <label className="block text-sm">Отговор
            <select name="answer" defaultValue={c?.answer ?? ""} className={input + " mt-1 h-11"}>
              <option value="">още няма</option><option value="agree">потвърждава салдото</option><option value="disagree">не е съгласен</option>
            </select>
          </label>
          <label className="block text-sm">Тяхното салдо (ако не са съгласни)<input name="their_amount" inputMode="decimal" defaultValue={c?.their_amount != null ? (c.their_amount / 100).toFixed(2) : ""} className={input + " mt-1 h-11"} /></label>
          <label className="block text-sm">Бележка<input name="note" defaultValue={c?.note ?? ""} className={input + " mt-1 h-11"} /></label>
          <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Запази</button>
        </form>
        {c && <div className="mt-3"><ConfirmDelete action={deleteConfirm} fields={{ id: c.id, back }} label="Изтрий записа за сверката" /></div>}
      </Card>
    </div>
  );
}

async function Unassigned({ asOf }: { asOf: string }) {
  const lines = await unassignedPartyLines(asOf);
  return (
    <Card id="detail" className="mt-6 overflow-x-auto p-5">
      <h2 className="font-semibold">Редове по 411 и 401 без контрагент</h2>
      <p className="mt-1 text-sm text-slate-600">Ръчни записи без избран контрагент, аванси без фактура, валутни преоценки. Отворете записа и изберете контрагент или го прехвърлете към фактура.</p>
      <table className="mt-3 w-full whitespace-nowrap text-sm tabular-nums">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Дата</th><th className="py-2">Запис</th><th className="py-2">Сметка</th><th className="py-2 text-right">Дебит</th><th className="py-2 text-right">Кредит</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((l, i) => (
            <tr key={i}><td className="py-1.5">{dmy(l.date)}</td>
              <td className="max-w-[360px] break-words py-1.5"><Link href={`/ledger/entry/${l.entry_id}`} className="hover:underline">№ {l.entry_id} {docLabel(l.doc_type)}</Link> · {l.description}</td>
              <td className="py-1.5 font-mono">{l.account}</td><td className="py-1.5 text-right">{l.debit ? money(l.debit) : ""}</td><td className="py-1.5 text-right">{l.credit ? money(l.credit) : ""}</td></tr>
          ))}
          {!lines.length && <tr><td colSpan={5} className="py-4 text-center text-slate-500">Няма такива редове.</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

async function Bank({ asOf, sel, diff }: { asOf: string; sel?: string; diff: number }) {
  const accs = await moneyAccounts(asOf);
  const focus = sel ?? accs.find((a) => a.recons.some((r) => r.id === diff))?.code;
  const back = (code: string) => `/ledger/recon?tab=bank&asof=${asOf}&acc=${code}`;
  const moves = focus ? await recentMoves(focus, asOf) : [];
  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {accs.map((a) => {
          const last = a.recons[0];
          const cash = a.code.startsWith("501");
          return (
            <Card key={a.code} className={cx("p-5", focus === a.code && "ring-2 ring-emerald-400")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold">{a.code} · {a.name}</p>{a.iban && <p className="font-mono text-xs text-slate-500">{a.iban}</p>}</div>
                {last ? (last.statement === last.ledger ? <Badge tone="green">сверено {dmy(last.date)}</Badge> : <Badge tone="red">разлика {money(last.ledger - last.statement)}</Badge>) : <Badge>несверено</Badge>}
              </div>
              <p className="mt-3 text-sm text-slate-600">Салдо в програмата към {dmy(asOf)}: <b className="tabular-nums text-slate-900">{money(a.balance)}</b>{a.currency !== "EUR" ? ` (в евро; сметка в ${a.currency})` : ""}</p>
              <form action={saveBankRecon} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <input type="hidden" name="account" value={a.code} /><input type="hidden" name="back" value={back(a.code)} />
                <label className="text-sm">Към дата<DateInput name="date" defaultValue={asOf} className={input + " mt-1 h-11"} /></label>
                <label className="text-sm">{cash ? "Преброени пари" : "Салдо по извлечение"}<input name="statement" inputMode="decimal" required placeholder="0,00" className={input + " mt-1 h-11"} /></label>
                <button className="h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Свери</button>
                <input name="note" placeholder="Бележка (по желание)" className={input + " h-10 sm:col-span-3"} />
              </form>
              {a.recons.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 text-sm tabular-nums">
                  {a.recons.slice(0, 6).map((r) => (
                    <li key={r.id} className={cx("flex items-center justify-between gap-2 py-1.5", r.id === diff && "font-semibold")}>
                      <span className="min-w-0 break-words">{dmy(r.date)} · банка {money(r.statement)} · програма {money(r.ledger)}{r.note ? ` · ${r.note}` : ""}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {r.statement === r.ledger ? <Badge tone="green">✓</Badge> : <Badge tone="red">{money(r.ledger - r.statement)}</Badge>}
                        <ConfirmDelete small action={deleteBankRecon} fields={{ id: r.id, back: back(a.code) }} label="Изтрий сверката" warning="Изтриване?" />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href={back(a.code) + "#moves"} className="mt-2 inline-block text-sm font-semibold text-emerald-700 hover:underline">Движения за последния месец</Link>
            </Card>
          );
        })}
      </div>
      {focus && (
        <Card id="moves" className="mt-6 overflow-x-auto p-5">
          <h2 className="font-semibold">Движения по {focus} за 31 дни до {dmy(asOf)}</h2>
          <p className="mt-1 text-sm text-slate-600">Сравнете ги ред по ред с извлечението. Най-честите причини за разлика: плащане, записано два пъти, банкова такса без запис, грешна дата или сума.</p>
          <table className="mt-3 w-full whitespace-nowrap text-sm tabular-nums">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Дата</th><th className="py-2">Основание</th><th className="py-2 text-right">Постъпление</th><th className="py-2 text-right">Плащане</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {moves.map((l, i) => (
                <tr key={i}><td className="py-1.5">{dmy(l.date)}</td>
                  <td className="max-w-[360px] break-words py-1.5"><Link href={sourceHref(l.doc_type, l.doc_id, l.entry_id)} className="hover:underline">{l.description}</Link></td>
                  <td className="py-1.5 text-right">{l.debit ? money(l.debit) : ""}</td><td className="py-1.5 text-right">{l.credit ? money(l.credit) : ""}</td></tr>
              ))}
              {!moves.length && <tr><td colSpan={4} className="py-4 text-center text-slate-500">Няма движения.</td></tr>}
            </tbody>
          </table>
        </Card>
      )}
      <div className="mt-6">
        <Explain title="Как се сверява">
          Въведете крайното салдо от банковото извлечение (или преброените пари в касата) към дата. Програмата го сравнява със салдото по сметката и запазва сверката. Ако има разлика, отдолу са движенията за последния месец, за да намерите липсващото или двойното плащане.
        </Explain>
      </div>
    </>
  );
}
