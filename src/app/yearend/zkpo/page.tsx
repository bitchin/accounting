import { Fragment } from "react";
import Link from "next/link";
import PrintSheet from "@/components/PrintSheet";
import { db } from "@/lib/db";
import { getCompany, NOW } from "@/lib/queries";
import { yearEnd, ZKPO_ARTICLES } from "@/lib/yearend";
import { addZkpoAdjust, deleteZkpoAdjust } from "@/lib/yearend-actions";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { ADVANCE_MONTHLY_OVER, ADVANCE_NONE_UNDER, EXP_TAX_KINDS, EXP_TAX_RATE, taxesData } from "@/lib/taxes";
import { money } from "@/lib/format";
import { cx } from "@/components/ui";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

/** Пренесени данъчни загуби (чл. 70 ЗКПО): загуба от последните 5 години, покрита от следващите печалби в реда на възникване. */
async function carriedLoss(y: number) {
  const years: { y: number; tp: number }[] = [];
  for (let py = y - 5; py < y; py++) {
    const pg = await db();
    const has = (await pg.query("select 1 from journal where extract(year from date)=$1 and doc_type not in ('opening') limit 1", [py])).rows.length;
    if (has) years.push({ y: py, tp: (await yearEnd(py)).taxProfit });
  }
  const pool: { y: number; left: number }[] = [];
  for (const { y: py, tp } of years) {
    if (tp < 0) { pool.push({ y: py, left: -tp }); continue; }
    let p = tp;
    for (const l of pool) { const u = Math.min(l.left, p); l.left -= u; p -= u; }
  }
  return pool.filter((l) => l.left > 0);
}

export default async function ZkpoDecl({ searchParams }: { searchParams: Promise<{ y?: string; err?: string }> }) {
  const sp = await searchParams;
  const y = Number(sp.y) || NOW.year - 1;
  const pg = await db();
  const [r, c, t, losses] = await Promise.all([yearEnd(y), getCompany(), taxesData(pg, y), carriedLoss(y)]);
  const inc = r.increases.reduce((s, i) => s + i.amount, 0), dec = r.decreases.reduce((s, i) => s + i.amount, 0);
  const lossAvail = losses.reduce((s, l) => s + l.left, 0);
  const lossUsed = r.taxProfit > 0 ? Math.min(lossAvail, r.taxProfit) : 0;
  const base = Math.max(0, r.taxProfit - lossUsed);
  const tax = Math.round(base * 0.1);
  const due = tax - t.advPaid;
  // данък върху разходите по видове (чл. 204 ЗКПО)
  const exp = Object.entries(EXP_TAX_KINDS).map(([k, label]) => {
    const b = t.exp.filter((e) => e.kind === k).reduce((s, e) => s + e.base, 0);
    return { label, base: b, tax: Math.round((b * EXP_TAX_RATE) / 100) };
  });
  const expTotal = exp.reduce((s, e) => s + e.tax, 0);
  // авансови вноски за следващата година (по нетните приходи от продажби за тази)
  const revenue = r.income.sales;
  const nextMode = revenue <= ADVANCE_NONE_UNDER ? "не се правят (приходите са до 300 000 лв. / 153 387,56 €)" : revenue > ADVANCE_MONTHLY_OVER ? "месечни" : "тримесечни";
  const row = (no: string, label: string, v: number | null, strong = false, sub = false) => (
    <tr className={cx(strong && "font-semibold")}>
      <td className="w-14 border border-slate-300 px-2 py-1.5 text-center font-mono text-xs text-slate-500">{no}</td>
      <td className={cx("border border-slate-300 px-2 py-1.5", sub && "pl-6 text-slate-600")}>{label}</td>
      <td className="w-36 border border-slate-300 px-2 py-1.5 text-right tabular-nums">{v === null ? "" : `${v < 0 ? "−" : ""}${money(Math.abs(v))}`}</td>
    </tr>
  );
  const h2 = "mt-6 mb-2 bg-slate-100 px-2 py-1.5 text-sm font-semibold uppercase tracking-wide print:bg-slate-100";
  return (
    <PrintSheet letterhead={false} back={`/yearend?y=${y}`} backLabel="Годишно приключване"
      actions={<div className="flex gap-2">{[NOW.year - 2, NOW.year - 1, NOW.year].map((x) => <Link key={x} href={`/yearend/zkpo?y=${x}`} className={cx("inline-flex h-11 items-center rounded-xl px-4 text-sm font-semibold ring-1", x === y ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200")}>{x}</Link>)}</div>}>
      <div className="text-sm">
        <p className="text-center text-xs uppercase tracking-wide text-slate-500">Работен вариант за попълване в портала на НАП</p>
        <h1 className="mt-1 text-center text-lg font-semibold">ГОДИШНА ДАНЪЧНА ДЕКЛАРАЦИЯ по чл. 92 от ЗКПО за {y} г.</h1>
        {y >= NOW.year && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-center text-xs text-amber-900 print:hidden">Годината още не е свършила. Цифрите са предварителни.</p>}
        {!r.closed && y < NOW.year && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-center text-xs text-amber-900 print:hidden">Годината не е приключена в програмата. Приключете я, за да се начисли данъкът (сметка 4541).</p>}

        <p className={h2}>Част I. Данни за данъчно задълженото лице</p>
        <table className="w-full border-collapse"><tbody>
          <tr><td className="w-1/3 border border-slate-300 px-2 py-1.5 text-slate-600">Наименование</td><td className="border border-slate-300 px-2 py-1.5 font-medium">{c.name}</td></tr>
          <tr><td className="border border-slate-300 px-2 py-1.5 text-slate-600">ЕИК</td><td className="border border-slate-300 px-2 py-1.5 font-mono">{c.eik}</td></tr>
          <tr><td className="border border-slate-300 px-2 py-1.5 text-slate-600">Адрес</td><td className="border border-slate-300 px-2 py-1.5">{c.address}</td></tr>
          <tr><td className="border border-slate-300 px-2 py-1.5 text-slate-600">Представляващ</td><td className="border border-slate-300 px-2 py-1.5">{c.manager}</td></tr>
        </tbody></table>

        <p className={h2}>Част II. Определяне на данъчния финансов резултат</p>
        <table className="w-full border-collapse"><tbody>
          {row("1", "Счетоводен финансов резултат (печалба + / загуба −)", r.profit, true)}
          {row("2", "Увеличения на счетоводния финансов резултат, общо", inc, true)}
          {r.increases.map((i, k) => <Fragment key={"i" + k}>{row(`2.${k + 1}`, i.label, i.amount, false, true)}</Fragment>)}
          {row("3", "Намаления на счетоводния финансов резултат, общо", dec, true)}
          {r.decreases.map((i, k) => <Fragment key={"d" + k}>{row(`3.${k + 1}`, i.label, i.amount, false, true)}</Fragment>)}
          {row("4", "Данъчен финансов резултат (1 + 2 − 3)", r.taxProfit, true)}
          {row("5", "Пренесени данъчни загуби от предходни години, приспаднати сега (чл. 70 ЗКПО)", lossUsed)}
          {row("6", r.taxProfit < 0 ? "Данъчна загуба за пренасяне в следващите 5 години" : "Данъчна печалба (данъчна основа)", r.taxProfit < 0 ? -r.taxProfit : base, true)}
        </tbody></table>
        <div className="mt-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 print:hidden">
          <Notice err={sp.err} />
          <p className="font-semibold">Други данъчни преобразувания</p>
          <p className="mt-1 text-xs text-slate-500">Амортизациите, данъкът върху разходите, отписаните активи и неизплатените заплати и хонорари към 31.12 се смятат сами. Тук добавете останалите, например глоби, разходи без документ, обезценки и провизии.</p>
          {[...r.increases, ...r.decreases].filter((a) => a.manualId).map((a) => (
            <form key={a.manualId} action={deleteZkpoAdjust} className="mt-2 flex items-center justify-between gap-2 text-sm">
              <input type="hidden" name="id" value={a.manualId} /><input type="hidden" name="year" value={y} />
              <span>{a.label}: <b>{money(a.amount)}</b></span>
              {!r.closed && <button className="text-xs font-medium text-rose-700 underline">Махни</button>}
            </form>
          ))}
          {!r.closed && <form action={addZkpoAdjust} className="mt-3 grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]">
            <input type="hidden" name="year" value={y} />
            <select name="article" className={input + " h-10"} aria-label="Вид">
              <optgroup label="Увеличения">{ZKPO_ARTICLES.filter((a) => a.side === "inc").map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>
              <optgroup label="Намаления">{ZKPO_ARTICLES.filter((a) => a.side === "dec").map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>
            </select>
            <input name="amount" inputMode="decimal" placeholder="Сума, €" className={input + " h-10"} aria-label="Сума" />
            <input name="note" placeholder="Бележка (по желание)" className={input + " h-10"} aria-label="Бележка" />
            <button className="h-10 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">Добави</button>
          </form>}
          {r.closed && <p className="mt-2 text-xs text-amber-800">Годината е приключена. За промяна отменете приключването от „<Go href={`/yearend?y=${y}`}>Годишно приключване</Go>“.</p>}
        </div>
        {losses.length > 0 && <p className="mt-1 text-xs text-slate-500">Неприспаднати загуби: {losses.map((l) => `${l.y} г. ${money(l.left)}`).join(", ")}.</p>}

        <p className={h2}>Част III. Корпоративен данък</p>
        <table className="w-full border-collapse"><tbody>
          {row("7", "Корпоративен данък 10% (ред 6 × 10%)", tax, true)}
          {row("8", "Внесени авансови вноски за годината", t.advPaid)}
          {row("9", due >= 0 ? "Данък за внасяне до 31 март " + (y + 1) : "Надвнесени авансови вноски (за прихващане или възстановяване)", Math.abs(due), true)}
          {r.tax !== tax && row("", "Данък, начислен в счетоводството при приключването (без пренесените загуби)", r.tax, false, true)}
        </tbody></table>

        <p className={h2}>Част IV. Авансови вноски за {y + 1} г.</p>
        <table className="w-full border-collapse"><tbody>
          {row("10", "Нетни приходи от продажби за годината", revenue)}
          {row("11", "Прогнозна данъчна печалба за следващата година (по данъчната основа за тази)", base)}
          {row("12", "Прогнозен данък (основа за авансовите вноски)", tax, true)}
          <tr><td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-xs text-slate-500">13</td><td className="border border-slate-300 px-2 py-1.5" colSpan={2}>Авансови вноски: <b>{nextMode}</b></td></tr>
        </tbody></table>

        <p className={h2}>Част V. Данък върху разходите (чл. 204 ЗКПО)</p>
        <table className="w-full border-collapse">
          <thead><tr className="text-xs text-slate-500"><th className="border border-slate-300 px-2 py-1 text-left">Вид разход</th><th className="w-32 border border-slate-300 px-2 py-1 text-right">Данъчна основа</th><th className="w-28 border border-slate-300 px-2 py-1 text-right">Данък {EXP_TAX_RATE}%</th></tr></thead>
          <tbody>
            {exp.map((e) => <tr key={e.label}><td className="border border-slate-300 px-2 py-1.5">{e.label}</td><td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{money(e.base)}</td><td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{money(e.tax)}</td></tr>)}
            <tr className="font-semibold"><td className="border border-slate-300 px-2 py-1.5" colSpan={2}>Общо данък върху разходите за внасяне до 31 март {y + 1}</td><td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{money(expTotal)}</td></tr>
          </tbody>
        </table>

        {t.divs.length > 0 && <>
          <p className={h2}>Справка: данък при източника върху дивиденти</p>
          <p>Разпределени дивиденти {money(t.divs.reduce((s, d) => s + d.gross, 0))}, удържан данък {money(t.divs.reduce((s, d) => s + d.tax, 0))}. Декларира се с декларация по чл. 55 ЗДДФЛ / чл. 201 ЗКПО до края на месеца след тримесечието.</p>
        </>}

        <p className="mt-6 text-xs text-slate-500">Декларацията се подава електронно в портала на НАП до 31 март {y + 1} заедно с годишния отчет за дейността. Програмата попълва основните редове. Други преобразувания (непризнати разходи по чл. 26, провизии, обезценки, неизплатени доходи на физически лица и др.) се добавят от счетоводителя.</p>
        <div className="mt-6 grid grid-cols-2 gap-6 text-xs print:mt-10">
          <p>Дата: ..................</p><p className="text-right">Подпис на представляващия: ..................</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-2 print:hidden">
          {due > 0 && <Link href={`/taxes/payment-order?what=corp&y=${y}`} className="inline-flex h-10 items-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Платежно за корпоративния данък</Link>}
          {expTotal > 0 && <Link href={`/taxes/payment-order?what=exptax&y=${y}`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Платежно за данъка върху разходите</Link>}
        </div>
      </div>
    </PrintSheet>
  );
}
