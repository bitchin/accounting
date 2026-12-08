import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, Replace, RotateCcw } from "lucide-react";
import { Badge, Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import DateInput from "@/components/DateInput";
import { NOW } from "@/lib/queries";
import { accounts, docLabel, DOC_TYPES } from "@/lib/ledger";
import { period } from "@/lib/ledger-links";
import { bulkFind, EDITABLE_TYPES, type BulkFilter } from "@/lib/acc-tools";
import { bulkChangeAccount, bulkStorno, bulkTransfer } from "@/lib/acc-tools-actions";
import { input } from "@/lib/styles";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
type SP = { from?: string; to?: string; account?: string; sub?: string; doc?: string; q?: string; err?: string; done?: string };
const dmy = (d: string) => d.split("-").reverse().join(".");

function Hidden({ f }: { f: BulkFilter }) {
  return <>{Object.entries({ from: f.from, to: f.to, account: f.account, sub: f.sub ? "1" : "", doc: f.doc, q: f.q }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
}

export default async function Bulk({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { from, to } = period(sp, NOW.date);
  const f: BulkFilter = { from, to, account: (sp.account ?? "").trim(), sub: sp.sub === "1", doc: sp.doc ?? "", q: (sp.q ?? "").trim() };
  const [rows, accs] = await Promise.all([bulkFind(f), accounts()]);
  const entries = new Set(rows.map((r) => r.entry_id));
  const editable = rows.filter((r) => EDITABLE_TYPES.includes(r.doc_type)).length;
  const byAcc = new Map<string, number>();
  for (const r of rows) byAcc.set(r.account, (byAcc.get(r.account) ?? 0) + r.debit - r.credit);
  const net = [...byAcc.values()].reduce((s, v) => s + v, 0);
  const searched = !!(f.account || f.q || f.doc);
  const accList = <datalist id="acc-list">{accs.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>;
  return (
    <>
      <Link href="/ledger/tools" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Инструменти</Link>
      <PageHeader title="Масови корекции" subtitle="Намерете редовете и ги поправете наведнъж" />
      <Notice err={sp.err} ok={sp.done} />
      {accList}
      <form className="mb-5 grid grid-cols-1 gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] lg:items-end">
        <label className="text-sm">От<DateInput name="from" defaultValue={from} className={input + " mt-1 h-11"} /></label>
        <label className="text-sm">До<DateInput name="to" defaultValue={to} className={input + " mt-1 h-11"} /></label>
        <label className="text-sm">Сметка<input name="account" list="acc-list" defaultValue={f.account} placeholder="напр. 602" className={input + " mt-1 h-11"} />
          <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" name="sub" value="1" defaultChecked={f.sub} />и подсметките</span></label>
        <label className="text-sm">Вид документ
          <select name="doc" defaultValue={f.doc} className={input + " mt-1 h-11"}><option value="">Всички</option>{Object.entries(DOC_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-sm">Текст в основанието<input name="q" defaultValue={f.q} placeholder="напр. наем" className={input + " mt-1 h-11"} /></label>
        <button className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800">Търси</button>
      </form>

      {!searched ? (
        <Card className="p-5 text-sm text-slate-600">Изберете сметка, вид документ или текст. Например: всички редове по 602 с текст „наем“ за годината, за да ги прехвърлите към 6021.</Card>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Намерени редове" value={rows.length >= 1000 ? "1000+" : rows.length} tone="violet" />
            <StatTile label="Записи" value={entries.size} tone="sky" />
            <StatTile label="Ръчни (за смяна)" value={editable} tone="emerald" hint="ръчни, сторно и начални салда" />
            <StatTile label="Сбор Дт − Кт" value={money(net)} tone="amber" />
          </div>

          {rows.length > 0 && <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><ArrowRightLeft size={18} className="text-emerald-600" />Прехвърли с коригиращ запис</h2>
              <p className="mt-1 text-sm text-slate-600">Един нов ръчен запис мести сбора към друга сметка. Оригиналите не се пипат. <b>Препоръчва се</b>, особено за записи от документи и за заключен период.</p>
              {f.account ? <form action={bulkTransfer} className="mt-3 space-y-2">
                <Hidden f={f} />
                <label className="block text-sm">Към сметка<input name="target" list="acc-list" required className={input + " mt-1 h-11"} /></label>
                <label className="block text-sm">Дата на записа<DateInput name="date" defaultValue={to < NOW.date ? to : NOW.date} className={input + " mt-1 h-11"} /></label>
                <input name="note" placeholder="Основание (по желание)" className={input + " h-11"} />
                <p className="text-xs text-slate-500">{[...byAcc.entries()].filter(([, v]) => v).map(([a, v]) => `${a}: ${v >= 0 ? "Дт" : "Кт"} ${money(Math.abs(v))}`).join(" · ")}</p>
                <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Създай записа</button>
              </form> : <p className="mt-3 text-sm text-amber-800">Изберете сметка във филтъра.</p>}
            </Card>
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><Replace size={18} className="text-violet-600" />Смени сметката в редовете</h2>
              <p className="mt-1 text-sm text-slate-600">Сменя сметката направо в {editable} ръчни реда. Редовете от фактури, плащания и заплати се пропускат: те се осчетоводяват от документа. Не работи в заключен период.</p>
              <form action={bulkChangeAccount} className="mt-3 space-y-2">
                <Hidden f={f} />
                <label className="block text-sm">Нова сметка<input name="target" list="acc-list" required className={input + " mt-1 h-11"} /></label>
                <button disabled={!editable} className="h-11 w-full rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-40">Смени в {editable} реда</button>
              </form>
            </Card>
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><RotateCcw size={18} className="text-rose-600" />Сторнирай намерените записи</h2>
              <p className="mt-1 text-sm text-slate-600">Сторно на всеки от {entries.size} записа (до 300 наведнъж). Вече сторнираните се пропускат.</p>
              <form action={bulkStorno} className="mt-3 space-y-2">
                <Hidden f={f} />
                <select name="mode" className={input + " h-11"}><option value="red">Червено сторно (с минус)</option><option value="black">Обратен запис (Дт ↔ Кт)</option></select>
                <select name="when" className={input + " h-11"}><option value="same">С датата на всеки запис</option><option value="date">С една дата:</option></select>
                <DateInput name="date" defaultValue={NOW.date} className={input + " h-11"} />
                <input name="reason" placeholder="Причина" className={input + " h-11"} />
                <button className="h-11 w-full rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700">Сторнирай</button>
              </form>
            </Card>
          </div>}

          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px] whitespace-nowrap text-sm tabular-nums">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-3">Запис</th><th className="px-3 py-3">Дата</th><th className="px-3 py-3">Документ</th><th className="px-3 py-3">Основание</th><th className="px-3 py-3">Сметка</th><th className="px-3 py-3 text-right">Дебит</th><th className="px-3 py-3 text-right">Кредит</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, 300).map((r) => (
                  <tr key={r.line_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2"><Link href={`/ledger/entry/${r.entry_id}`} className="font-medium text-emerald-700 hover:underline">{r.entry_id}</Link></td>
                    <td className="px-3 py-2">{dmy(r.date)}</td>
                    <td className="px-3 py-2">{docLabel(r.doc_type)} {EDITABLE_TYPES.includes(r.doc_type) ? "" : <Badge tone="slate">от документ</Badge>} {r.reversed && <Badge tone="red">сторниран</Badge>}</td>
                    <td className="min-w-[200px] max-w-[360px] break-words px-3 py-2" title={r.description}>{r.description}</td>
                    <td className="px-3 py-2 font-mono">{r.account}</td>
                    <td className={cx("px-3 py-2 text-right", r.debit < 0 && "text-rose-600")}>{r.debit ? money(r.debit) : ""}</td>
                    <td className={cx("px-3 py-2 text-right", r.credit < 0 && "text-rose-600")}>{r.credit ? money(r.credit) : ""}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Няма редове по този филтър.</td></tr>}
              </tbody>
            </table>
          </Card>
          {rows.length > 300 && <p className="mt-2 text-xs text-slate-500">Показани са първите 300 от {rows.length} реда. Действията важат за всички намерени.</p>}
        </>
      )}
      <div className="mt-6">
        <Explain title="Кое действие да избера">
          <b>Прехвърлянето</b> е най-безопасно: добавя един запис и всичко остава проследимо. <b>Смяната на сметката</b> е за грешка в ръчни записи в отворен период, когато не искате допълнителни записи. <b>Сторното</b> отменя записите изцяло, например двойно въведени. Месеци, приключени по ДДС, не се засягат, ако корекцията пипа сметки 453.
        </Explain>
      </div>
    </>
  );
}
