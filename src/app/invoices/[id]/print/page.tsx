import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import { CompanySign } from "@/components/Letterhead";
import { getCompany, getInvoice } from "@/lib/queries";
import { amountInWords } from "@/lib/templates";
import { money } from "@/lib/format";
import { DOC_LABEL, reasonBasis } from "@/lib/invoice-lines";
import { paymentMethodLabel } from "@/lib/invoice-payment";

export const dynamic = "force-dynamic";

const d = (iso: string) => iso.split("-").reverse().join(".");

export default async function InvoicePrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ copy?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [i, c] = await Promise.all([getInvoice(Number(id)), getCompany()]);
  if (!i) notFound();
  const ours = { name: c.name, eik: c.eik, vat: c.vat_registered ? c.vat_no : "", address: c.address, mol: c.manager };
  const theirs = { name: i.party, eik: i.eik ?? "", vat: i.vat_no ?? "", address: "", mol: "" };
  const [supplier, recipient] = i.kind === "out" ? [ours, theirs] : [theirs, ours];
  const total = i.net + i.vat;
  const reasons = [...new Set(i.lines.filter((l) => l.vat_rate === 0).map((l) => reasonBasis(l.vat_reason) || "………………"))];
  const basis = reasons.length ? `Основание за неначисляване на ДДС: ${reasons.join("; ")}` : "";
  const byRate = [...new Set(i.lines.map((l) => l.vat_rate))].sort((a, b) => b - a).map((r) => ({ r, net: i.lines.filter((l) => l.vat_rate === r).reduce((s, l) => s + l.net, 0), vat: i.lines.filter((l) => l.vat_rate === r).reduce((s, l) => s + l.vat, 0) }));
  const q = (n: number) => String(n).replace(".", ",");
  const label = sp.copy ? "КОПИЕ" : "ОРИГИНАЛ";
  return (
    <PrintSheet letterhead={i.kind === "out"} back={`/invoices/${i.id}`} backLabel={`${DOC_LABEL[i.doc_type]} ${i.number}`}
      actions={<a href={`/invoices/${i.id}/print${sp.copy ? "" : "?copy=1"}`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">{sp.copy ? "Оригинал" : "Копие"}</a>}>
      <div className="text-[13px] leading-snug text-slate-900 print:text-[10.5pt]">
        <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
          <div><p className="text-2xl font-bold tracking-wide">{DOC_LABEL[i.doc_type].toUpperCase()}</p><p className="text-sm font-semibold">{label}</p>{i.annulled && <p className="mt-1 inline-block border-2 border-rose-600 px-2 text-lg font-bold tracking-widest text-rose-600">АНУЛИРАН</p>}</div>
          <div className="text-right">
            <p>№ <b className="text-base tabular-nums">{i.number.padStart(10, "0")}</b></p>
            <p>Дата на издаване: <b>{d(i.date)}</b></p>
            <p>Дата на данъчното събитие: <b>{d(i.tax_date ?? i.date)}</b></p>
            {i.ref && <p>Към фактура № <b className="tabular-nums">{i.ref.number}</b> от {d(i.ref.date)}</p>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-b border-slate-300 py-3">
          {[["Доставчик", supplier], ["Получател", recipient]].map(([t, p]) => {
            const x = p as typeof ours;
            return (
              <div key={t as string}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t as string}</p>
                <p className="mt-1 font-bold">{x.name || "…………………"}</p>
                <p>ЕИК: {x.eik || "…………"}</p>
                {x.vat ? <p>ДДС №: {x.vat}</p> : null}
                <p>Адрес: {x.address || "…………………………"}</p>
                <p>МОЛ: {x.mol || "…………………"}</p>
              </div>
            );
          })}
        </div>
        <table className="mt-3 w-full border-collapse text-left">
          <thead><tr className="border-b border-slate-900 text-[11px] uppercase text-slate-600"><th className="py-1.5 pr-2">№</th><th className="py-1.5 pr-2">Наименование на стоката / услугата</th><th className="py-1.5 pr-2 text-right">Мярка</th><th className="py-1.5 pr-2 text-right">К-во</th><th className="py-1.5 pr-2 text-right">Ед. цена</th><th className="py-1.5 text-right">Стойност</th></tr></thead>
          <tbody>{i.lines.map((l) => (
            <tr key={l.pos} className="border-b border-slate-200"><td className="py-2 pr-2 align-top">{l.pos}</td><td className="py-2 pr-2">{l.description}{byRate.length > 1 ? <span className="text-slate-500"> (ДДС {l.vat_rate}%)</span> : null}{l.discount_pct ? <span className="text-slate-500"> (търговска отстъпка {String(l.discount_pct).replace(".", ",")}%)</span> : null}</td><td className="py-2 pr-2 text-right">{l.unit}</td><td className="py-2 pr-2 text-right tabular-nums">{q(l.qty)}</td><td className="py-2 pr-2 text-right tabular-nums">{money(l.price)}</td><td className="py-2 text-right tabular-nums">{money(l.net)}</td></tr>
          ))}</tbody>
        </table>
        <div className="mt-3 flex justify-end">
          <table className="w-full max-w-xs tabular-nums">
            <tbody>
              {byRate.map((b) => <tr key={b.r}><td className="py-0.5">Данъчна основа{byRate.length > 1 ? ` ${b.r}%` : ""}</td><td className="py-0.5 text-right">{money(b.net)}</td></tr>)}
              {byRate.filter((b) => b.r > 0).map((b) => <tr key={"v" + b.r}><td className="py-0.5">ДДС {b.r}%</td><td className="py-0.5 text-right">{money(b.vat)}</td></tr>)}
              {byRate.every((b) => b.r === 0) && <tr><td className="py-0.5">ДДС</td><td className="py-0.5 text-right">{money(0)}</td></tr>}
              <tr className="border-t border-slate-900 font-bold"><td className="py-1">Сума за плащане</td><td className="py-1 text-right">{money(total)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2"><span className="text-slate-600">Словом:</span> <b>{total < 0 ? "минус " : ""}{amountInWords(Math.abs(total))}</b></p>
        {basis && <p className="mt-2">{basis}</p>}
        <div className="mt-3 grid grid-cols-2 gap-4 border-t border-slate-300 pt-3">
          <div><p>Начин на плащане: {paymentMethodLabel(i.payment_method)}</p>{i.payment_method === "bank" && i.kind === "out" && c.iban && <p>IBAN: {c.iban}{c.bank ? `, ${c.bank}` : ""}</p>}<p>Падеж: {d(i.due)}</p>{i.kind === "out" && i.no_receipt && <p>Плащане по банков път. За тази продажба не е издаден касов бон.</p>}</div>
          <div><p>Място на сделката: {c.address ? c.address.split(",")[0] : "…………"}</p></div>
        </div>
        <div className="mt-12 grid grid-cols-2 gap-10">
          <div className="flex flex-col justify-end"><div className="border-t border-slate-500 pt-1 text-[12px]">Получил: (име, подпис)</div></div>
          <div className="flex flex-col justify-end">{i.kind === "out" && <CompanySign />}<div className="border-t border-slate-500 pt-1 text-[12px]">Съставил: {i.kind === "out" ? ours.mol : ""}</div></div>
        </div>
        <p className="mt-6 text-[10px] text-slate-500">Съгласно чл. 114, ал. 6 от ЗДДС подписът и печатът не са задължителни реквизити на фактурата.</p>
      </div>
    </PrintSheet>
  );
}
