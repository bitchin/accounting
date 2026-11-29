import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import { CompanySign } from "@/components/Letterhead";
import { db } from "@/lib/db";
import { getCompany } from "@/lib/queries";
import { DOC_KINDS, docLines, listSalesDocs, totals } from "@/lib/sales-docs";
import { amountInWords } from "@/lib/templates";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
const d = (iso: string) => iso.split("-").reverse().join(".");
const q = (n: number) => String(n).replace(".", ",");

export default async function SalesDocPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pg = await db();
  const doc = (await listSalesDocs(pg, undefined, Number(id)))[0];
  if (!doc) notFound();
  const [c, lines, party] = await Promise.all([getCompany(), docLines(pg, doc.id), pg.query<{ eik: string | null; vat_no: string | null; address: string | null; mol: string | null }>("select eik, vat_no, address, mol from parties where id=$1", [doc.party_id])]);
  const p = party.rows[0];
  const k = DOC_KINDS[doc.kind], t = totals(lines);
  const total = t.net + t.vat;
  return (
    <PrintSheet back={`/sales-docs/${doc.id}`} backLabel={`${k.label} ${doc.number}`} name={`${k.label} ${doc.number}`}>
      <div className="text-[13px] leading-snug text-slate-900 print:text-[10.5pt]">
        <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
          <div><p className="text-2xl font-bold tracking-wide">{k.label.toUpperCase()}</p>{doc.kind === "proforma" && <p className="text-xs text-slate-600">Не е данъчен документ</p>}</div>
          <div className="text-right"><p>№ <b className="tabular-nums">{doc.number}</b></p><p>Дата: <b>{d(doc.date)}</b></p>{doc.valid_until && <p>{doc.kind === "offer" ? "Валидна до" : "Платете до"}: <b>{d(doc.valid_until)}</b></p>}</div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-b border-slate-300 py-3">
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">От</p><p className="mt-1 font-bold">{c.name}</p><p>ЕИК: {c.eik}</p>{c.vat_registered && c.vat_no ? <p>ДДС №: {c.vat_no}</p> : null}<p>Адрес: {c.address}</p></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">До</p><p className="mt-1 font-bold">{doc.party}</p><p>ЕИК: {p?.eik || "…………"}</p>{p?.vat_no ? <p>ДДС №: {p.vat_no}</p> : null}{p?.address ? <p>Адрес: {p.address}</p> : null}</div>
        </div>
        <table className="mt-3 w-full border-collapse text-left">
          <thead><tr className="border-b border-slate-900 text-[11px] uppercase text-slate-600"><th className="py-1.5 pr-2">№</th><th className="py-1.5 pr-2">Описание</th><th className="py-1.5 pr-2 text-right">Мярка</th><th className="py-1.5 pr-2 text-right">К-во</th>{k.prices && <><th className="py-1.5 pr-2 text-right">Ед. цена</th><th className="py-1.5 text-right">Стойност</th></>}</tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={l.id} className="border-b border-slate-200"><td className="py-2 pr-2 align-top">{i + 1}</td><td className="py-2 pr-2">{l.description}{l.discount_pct ? <span className="text-slate-500"> (отстъпка {q(l.discount_pct)}%)</span> : null}</td><td className="py-2 pr-2 text-right">{l.unit}</td><td className="py-2 pr-2 text-right tabular-nums">{q(l.qty)}</td>{k.prices && <><td className="py-2 pr-2 text-right tabular-nums">{money(l.price)}</td><td className="py-2 text-right tabular-nums">{money(t.lines[i].net)}</td></>}</tr>
          ))}</tbody>
        </table>
        {k.prices && <>
          <div className="mt-3 flex justify-end"><table className="w-full max-w-xs tabular-nums"><tbody>
            <tr><td className="py-0.5">Данъчна основа</td><td className="py-0.5 text-right">{money(t.net)}</td></tr>
            <tr><td className="py-0.5">ДДС</td><td className="py-0.5 text-right">{money(t.vat)}</td></tr>
            <tr className="border-t border-slate-900 font-bold"><td className="py-1">Общо</td><td className="py-1 text-right">{money(total)}</td></tr>
          </tbody></table></div>
          <p className="mt-2"><span className="text-slate-600">Словом:</span> <b>{amountInWords(total)}</b></p>
        </>}
        {doc.kind === "proforma" && c.iban && <p className="mt-3">Плащане по банков път: IBAN <b>{c.iban}</b>{c.bank ? `, ${c.bank}` : ""}. Основание: проформа № {doc.number}.</p>}
        {doc.note && <p className="mt-3">{doc.note}</p>}
        <div className="mt-12 grid grid-cols-2 gap-10">
          <div className="flex flex-col justify-end"><div className="border-t border-slate-500 pt-1 text-[12px]">{doc.kind === "receipt" ? "Получил: (име, подпис)" : doc.kind === "order" ? "Клиент: (подпис)" : "За клиента"}</div></div>
          <div className="flex flex-col justify-end"><CompanySign /><div className="border-t border-slate-500 pt-1 text-[12px]">За {c.name}: {c.manager}</div></div>
        </div>
      </div>
    </PrintSheet>
  );
}
