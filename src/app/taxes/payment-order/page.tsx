import { amount } from "@/lib/format";
import { Download } from "lucide-react";
import PrintSheet from "@/components/PrintSheet";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { getCompany, NOW } from "@/lib/queries";
import { budgetCodes, buildOrders, DOC_KINDS, NAP_BIC, NAP_NAME, type Order } from "@/lib/budget-pay";
import { saveBudgetCode } from "@/lib/budget-actions";
import { bicFor } from "@/lib/bankfiles";
import { money } from "@/lib/format";
import { eurWords } from "@/lib/words";
import { input } from "@/lib/styles";
import { Go } from "@/components/LinkedText";
import LinkedText from "@/components/LinkedText";

export const dynamic = "force-dynamic";

const WHAT = { vat: "ДДС за месец", payroll: "Осигуровки и данъци по заплатите", advance: "Авансова вноска по ЗКПО", corp: "Корпоративен данък (годишен)", exptax: "Данък върху разходите", divtax: "Данък върху дивиденти" } as const;
const MONTHLY = ["vat", "payroll", "divtax"];
const dmy = (s: string) => (s ? s.split("-").reverse().join(".") : "");
const spaced = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();
const ADV = ["I тримесечие / януари", "II тримесечие / февруари", "III тримесечие / март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];

type SP = { what?: string; y?: string; m?: string; n?: string; err?: string; saved?: string };

export default async function PaymentOrder({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const what = (sp.what && sp.what in WHAT ? sp.what : "vat") as keyof typeof WHAT;
  const prevM = NOW.month === 1 ? 12 : NOW.month - 1, prevY = NOW.month === 1 ? NOW.year - 1 : NOW.year;
  const yearly = what === "corp" || what === "exptax";
  const y = Number(sp.y) || (yearly ? NOW.year - 1 : prevY), m = Number(sp.m) || prevM, n = Number(sp.n) || 0;
  const pg = await db();
  const [c, codes, res] = await Promise.all([getCompany(), budgetCodes(pg), buildOrders(pg, what, y, m, n)]);
  const q = `what=${what}&y=${y}&m=${m}&n=${n}`;
  const back = `/taxes/payment-order?${q}`;
  const total = res.orders.reduce((s, o) => s + o.amount, 0);
  return (
    <PrintSheet letterhead={false} back="/taxes" backLabel="Данъци на фирмата"
      actions={res.orders.length > 0 && <a href={`/taxes/payment-order/sepa?${q}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={18} />Файл за банката (SEPA XML)</a>}>
      <div className="print:hidden">
        <Notice err={sp.err} ok={sp.saved && "Запазено. Важи за следващите нареждания на фирмата."} />
        <form className="mb-6 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-4">
          <label className="col-span-2 text-sm">Какво плащате
            <select name="what" defaultValue={what} className={input + " mt-1 h-11"}>{Object.entries(WHAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="text-sm">Година<input name="y" type="number" defaultValue={y} className={input + " mt-1 h-11"} /></label>
          {MONTHLY.includes(what) && <label className="text-sm">Месец<select name="m" defaultValue={m} className={input + " mt-1 h-11"}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{String(i + 1).padStart(2, "0")}</option>)}</select></label>}
          {what === "advance" && <label className="text-sm">Вноска<select name="n" defaultValue={n} className={input + " mt-1 h-11"}>{ADV.map((l, i) => <option key={i} value={i}>{l}</option>)}</select></label>}
          <button className="col-span-2 h-11 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-4 sm:w-auto sm:px-6">Покажи</button>
        </form>
        <h1 className="text-xl font-semibold">{res.title}</h1>
        {res.note && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100"><LinkedText text={res.note} /></p>}
        {res.orders.length > 1 && <p className="mt-2 text-sm text-slate-600">{res.orders.length} отделни нареждания, общо <b>{money(total)}</b>. Всеки вид плащане е с отделно нареждане.</p>}
        {!c.iban && <p className="mt-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">Въведете IBAN на фирмата в „<Go href="/settings">Данни за фирмата</Go>“, за да излиза в нарежданията и във файла за банката.</p>}
        <p className="mt-2 text-xs text-slate-500">IBAN-ите и кодовете за вид плащане са по подразбиране. Сверете ги с nra.bg („Сметки и кодове за плащане“) преди първото плащане и ги поправете отдолу, ако са други.</p>
      </div>

      {res.orders.map((o, i) => <OrderForm key={i} o={o} c={c} />)}

      {res.orders.length > 0 && (
        <details className="mt-8 rounded-xl bg-slate-50 p-4 print:hidden">
          <summary className="cursor-pointer text-sm font-semibold">IBAN и код за вид плащане</summary>
          <div className="mt-3 space-y-3">
            {[...new Set(res.orders.map((o) => o.type))].map((k) => (
              <form key={k} action={saveBudgetCode} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px_110px_auto_auto] sm:items-end">
                <input type="hidden" name="kind" value={k} /><input type="hidden" name="back" value={back} />
                <p className="text-sm font-medium sm:pb-3">{codes[k].label}{codes[k].custom && <span className="ml-1 text-xs text-emerald-700">(ваша стойност)</span>}</p>
                <label className="text-xs">IBAN на НАП<input name="iban" defaultValue={codes[k].iban} className={input + " h-10 font-mono text-sm"} /></label>
                <label className="text-xs">Вид плащане<input name="code" defaultValue={codes[k].code} inputMode="numeric" className={input + " h-10 font-mono text-sm"} /></label>
                <button className="h-10 rounded-lg bg-white px-3 text-sm font-semibold ring-1 ring-slate-200">Запази</button>
                {codes[k].custom && <button name="reset" value="1" className="h-10 px-2 text-xs text-slate-500 hover:underline">По подразбиране</button>}
              </form>
            ))}
          </div>
        </details>
      )}
    </PrintSheet>
  );
}

function OrderForm({ o, c }: { o: Order; c: { name: string; eik: string; iban: string; bank: string } }) {
  const cell = "border border-slate-400 px-2 py-1.5 align-top";
  const lbl = "block text-[10px] uppercase tracking-wide text-slate-500";
  return (
    <section className="mt-8 break-inside-avoid text-sm print:mt-0 print:break-after-page">
      <div className="mb-2 flex items-end justify-between gap-2">
        <div><p className="text-base font-semibold">ПЛАТЕЖНО НАРЕЖДАНЕ / ВНОСНА БЕЛЕЖКА</p><p className="text-xs text-slate-600">за плащане от / към бюджета · {o.label}</p></div>
        {o.due && <p className="text-right text-xs">Срок за плащане<br /><b className="text-sm">{dmy(o.due)}</b></p>}
      </div>
      <table className="w-full border-collapse">
        <tbody>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Платете на (име на получателя)</span>{NAP_NAME}</td></tr>
          <tr><td className={cell} colSpan={2}><span className={lbl}>IBAN на получателя</span><span className="font-mono">{spaced(o.iban)}</span></td><td className={cell}><span className={lbl}>BIC на банката на получателя</span><span className="font-mono">{NAP_BIC}</span></td></tr>
          <tr><td className={cell} colSpan={2}><span className={lbl}>При банка</span>БНБ</td><td className={cell}><span className={lbl}>Вид валута / Сума</span><b className="tabular-nums">EUR {amount(o.amount)}</b></td></tr>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Сума словом</span>{eurWords(o.amount)}</td></tr>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Основание за плащане</span>{o.reason}</td></tr>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Още пояснения</span>&nbsp;</td></tr>
          <tr>
            <td className={cell}><span className={lbl}>Вид плащане (код)</span><span className="font-mono font-semibold">{o.code}</span></td>
            <td className={cell}><span className={lbl}>Вид и № на документа</span>{o.docKind} · {DOC_KINDS[o.docKind]}{o.docNo ? ` № ${o.docNo}` : ""}</td>
            <td className={cell}><span className={lbl}>Дата на документа</span>{dmy(o.docDate) || " "}</td>
          </tr>
          <tr><td className={cell} colSpan={2}><span className={lbl}>Период, за който се плаща</span>от {dmy(o.periodFrom)} до {dmy(o.periodTo)}</td><td className={cell}><span className={lbl}>ЕИК / БУЛСТАТ на задълженото лице</span><span className="font-mono">{c.eik}</span></td></tr>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Задължено лице</span>{c.name}</td></tr>
          <tr><td className={cell} colSpan={3}><span className={lbl}>Наредител</span>{c.name}</td></tr>
          <tr><td className={cell} colSpan={2}><span className={lbl}>IBAN на наредителя</span><span className="font-mono">{c.iban ? spaced(c.iban.replace(/\s/g, "")) : ""}</span></td><td className={cell}><span className={lbl}>BIC на банката на наредителя</span><span className="font-mono">{c.iban ? bicFor(c.iban) ?? "" : ""}</span></td></tr>
          <tr><td className={cell}><span className={lbl}>Платежна система</span>БИСЕРА / RINGS</td><td className={cell}><span className={lbl}>Дата на представяне</span>&nbsp;</td><td className={cell}><span className={lbl}>Подпис на наредителя</span>&nbsp;</td></tr>
        </tbody>
      </table>
    </section>
  );
}
