import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import { getCompany, getInvoice } from "@/lib/queries";
import { amountInWords } from "@/lib/templates";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

const d = (iso: string) => iso.split("-").reverse().join(".");

/** Протокол по чл. 117 ЗДДС за самоначисляване при покупка от ЕС или по чл. 163а. */
export default async function ProtocolPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [i, c] = await Promise.all([getInvoice(Number(id)), getCompany()]);
  if (!i || !i.rc_type) notFound();
  const basis = i.rc_type === "vop" ? "чл. 84 ЗДДС (вътреобщностно придобиване на стоки)" : i.rc_type === "163a" ? "чл. 163а, ал. 2 ЗДДС (вътрешно обратно начисляване)" : "чл. 82, ал. 2 ЗДДС (получена услуга от доставчик от ЕС)";
  const no = (i.protocol_no ?? "").padStart(10, "0");
  return (
    <PrintSheet back={`/invoices/${i.id}`} backLabel={`Фактура ${i.number}`}>
      <div className="text-[13px] leading-snug text-slate-900 print:text-[10.5pt]">
        <div className="border-b-2 border-slate-900 pb-3 text-center">
          <p className="text-2xl font-bold tracking-wide">ПРОТОКОЛ</p>
          <p className="text-sm">по чл. 117, ал. 1 от ЗДДС</p>
          <p className="mt-2">№ <b className="tabular-nums">{no}</b> от <b>{d(i.date)}</b></p>
        </div>
        <div className="grid grid-cols-2 gap-4 border-b border-slate-300 py-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Получател (съставител на протокола)</p>
            <p className="mt-1 font-bold">{c.name || "…………………"}</p>
            <p>ЕИК: {c.eik || "…………"}</p>
            <p>ДДС №: {c.vat_no || "…………"}</p>
            <p>Адрес: {c.address || "…………………………"}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Доставчик</p>
            <p className="mt-1 font-bold">{i.party}</p>
            <p>ДДС №: {i.vat_no || i.eik || "…………"}</p>
            <p>Държава: {i.country === "EU" ? "държава членка на ЕС" : i.country}</p>
          </div>
        </div>
        <p className="mt-3">Основание за начисляване на данъка: <b>{basis}</b>.</p>
        <p>Към фактура на доставчика № <b>{i.number}</b> от {d(i.date)}.</p>
        <table className="mt-3 w-full border-collapse text-left">
          <thead><tr className="border-b border-slate-900 text-[11px] uppercase text-slate-600"><th className="py-1.5 pr-2">№</th><th className="py-1.5 pr-2">Стока / услуга</th><th className="py-1.5 pr-2 text-right">К-во</th><th className="py-1.5 pr-2 text-right">Данъчна основа</th><th className="py-1.5 pr-2 text-right">Ставка</th><th className="py-1.5 text-right">ДДС</th></tr></thead>
          <tbody>{i.lines.map((l) => (
            <tr key={l.pos} className="border-b border-slate-200"><td className="py-2 pr-2">{l.pos}</td><td className="py-2 pr-2">{l.description}</td><td className="py-2 pr-2 text-right tabular-nums">{String(l.qty).replace(".", ",")} {l.unit}</td><td className="py-2 pr-2 text-right tabular-nums">{money(l.net)}</td><td className="py-2 pr-2 text-right">{l.vat_rate}%</td><td className="py-2 text-right tabular-nums">{money(l.vat)}</td></tr>
          ))}</tbody>
        </table>
        <div className="mt-3 flex justify-end">
          <table className="w-full max-w-xs tabular-nums"><tbody>
            <tr><td className="py-0.5">Данъчна основа</td><td className="py-0.5 text-right">{money(i.net)}</td></tr>
            <tr className="border-t border-slate-900 font-bold"><td className="py-1">Начислен ДДС</td><td className="py-1 text-right">{money(i.rc_vat)}</td></tr>
          </tbody></table>
        </div>
        <p className="mt-2"><span className="text-slate-600">Словом (ДДС):</span> <b>{amountInWords(i.rc_vat)}</b></p>
        <p className="mt-3 text-[12px] text-slate-600">Данъкът се отразява в дневника за продажбите ({i.rc_type === "163a" ? "кл. 11 и 21" : "кл. 12 и 22"}) и в дневника за покупките с право на данъчен кредит (кл. 31 и 41) за същия данъчен период.</p>
        <div className="mt-12 grid grid-cols-2 gap-10">
          <div />
          <div><div className="border-t border-slate-500 pt-1 text-[12px]">Съставил: {c.manager}</div></div>
        </div>
      </div>
    </PrintSheet>
  );
}
