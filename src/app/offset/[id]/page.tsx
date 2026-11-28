import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import ConfirmDelete from "@/components/ConfirmDelete";
import Notice from "@/components/Notice";
import Entries from "@/components/Entries";
import { db } from "@/lib/db";
import { ensureBanking } from "@/lib/banking";
import { deleteOffset } from "@/lib/banking-actions";
import { docEntries, getCompany } from "@/lib/queries";
import { longDate, money } from "@/lib/format";
import { eurWords } from "@/lib/words";

export const dynamic = "force-dynamic";

type Inv = { number: string; date: string; net: number; vat: number; party: string; eik: string | null; address: string | null };

export default async function OffsetProtocol({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const pg = await db();
  await ensureBanking(pg);
  const o = (await pg.query<{ id: number; date: string; amount: number; note: string | null; third_party: string | null; out_invoice_id: number; in_invoice_id: number }>("select id, date::text, amount, note, third_party, out_invoice_id, in_invoice_id from offsets where id=$1", [id])).rows[0];
  if (!o) notFound();
  const inv = async (iid: number) => (await pg.query<Inv>("select i.number, i.date::text, i.net, i.vat, p.name party, p.eik, null::text address from invoices i join parties p on p.id=i.party_id where i.id=$1", [iid])).rows[0];
  const [a, b, company, entries] = await Promise.all([inv(o.out_invoice_id), inv(o.in_invoice_id), getCompany(), docEntries("offset", id)]);
  const same = a.party === b.party;
  const bg = (d: string) => d.split("-").reverse().join(".");
  return (
    <>
      <Notice err={sp.err} ok={sp.saved && "Прихващането е записано. Отпечатайте протокола и го подпишете."} />
      <PrintSheet back="/offset" backLabel="Прихващане" actions={<ConfirmDelete action={deleteOffset} fields={{ id }} label="Изтрий" warning="Записът и протоколът ще се премахнат." />}>
        <h1 className="text-center text-xl font-bold">ПРОТОКОЛ ЗА ПРИХВАЩАНЕ № {o.id}</h1>
        <p className="mt-1 text-center text-sm">от {longDate(o.date)}</p>
        <p className="mt-6 text-sm leading-relaxed">Днес, {bg(o.date)}, между:</p>
        <p className="mt-2 text-sm leading-relaxed">1. <b>{company.name}</b>, ЕИК {company.eik}, {company.address}, представлявано от {company.manager || "…………………"}, и</p>
        <p className="mt-2 text-sm leading-relaxed">2. <b>{same ? a.party : `${a.party} и ${b.party}`}</b>{same && a.eik ? `, ЕИК ${a.eik}` : ""}{!same && o.third_party ? `, въз основа на ${o.third_party}` : ""},</p>
        <p className="mt-4 text-sm leading-relaxed">на основание чл. 103 и сл. от Закона за задълженията и договорите се извършва прихващане на насрещни изискуеми задължения, както следва:</p>
        <table className="mt-4 w-full border-collapse text-sm">
          <thead><tr className="border-b border-slate-300 text-left"><th className="py-2">Документ</th><th>Контрагент</th><th className="text-right">Сума по документа</th></tr></thead>
          <tbody>
            <tr className="border-b border-slate-100"><td className="py-2">Вземане на {company.name}: ф-ра № {a.number} от {bg(a.date)}</td><td>{a.party}</td><td className="text-right">{money(a.net + a.vat)}</td></tr>
            <tr className="border-b border-slate-100"><td className="py-2">Задължение на {company.name}: ф-ра № {b.number} от {bg(b.date)}</td><td>{b.party}</td><td className="text-right">{money(b.net + b.vat)}</td></tr>
          </tbody>
        </table>
        <p className="mt-4 text-sm leading-relaxed">Прихваща се сумата от <b>{money(o.amount)}</b> ({eurWords(o.amount)}). С подписването на протокола задълженията се погасяват до размера на по-малкото от тях.{o.note ? ` ${o.note}` : ""}</p>
        <div className="mt-16 grid grid-cols-2 gap-8 text-sm"><div><p className="border-t border-slate-400 pt-1">За {company.name}</p></div><div><p className="border-t border-slate-400 pt-1">За {same ? a.party : `${a.party} / ${b.party}`}</p></div></div>
      </PrintSheet>
      <div className="mx-auto mt-6 max-w-[210mm] print:hidden"><Entries entries={entries} /></div>
    </>
  );
}
