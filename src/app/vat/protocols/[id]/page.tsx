import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import ConfirmDelete from "@/components/ConfirmDelete";
import Notice from "@/components/Notice";
import { Card } from "@/components/ui";
import Entries from "@/components/Entries";
import { db } from "@/lib/db";
import { NOW, docEntries, getCompany } from "@/lib/queries";
import { money } from "@/lib/format";
import { amountInWords } from "@/lib/templates";
import { deleteVatProtocol } from "@/lib/vat-protocol-actions";
import { PROTOCOL_KIND, type ProtocolKind } from "@/lib/vat-protocols";
import ProtocolForm from "../ProtocolForm";

export const dynamic = "force-dynamic";
const d = (iso: string) => iso.split("-").reverse().join(".");

export default async function VatProtocol({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const pg = await db();
  const p = (await pg.query<{ id: number; kind: ProtocolKind; number: string; date: string; description: string; base: number; vat_rate: number; vat: number; account: string; note: string | null }>(
    "select id, kind, number, date::text, description, base, vat_rate, vat, account, note from vat_protocols where id=$1", [Number(id)])).rows[0];
  if (!p) notFound();
  const [c, entries] = await Promise.all([getCompany(), docEntries("vat_protocol", p.id)]);
  const [y, m] = p.date.split("-").map(Number);
  const locked = (await pg.query("select 1 from vat_periods where year=$1 and month=$2", [y, m])).rows.length > 0;
  const k = PROTOCOL_KIND[p.kind];
  return (
    <PrintSheet back="/vat/protocols" backLabel="Протоколи" name={`Протокол ${p.number}`}>
      <div className="print:hidden"><Notice err={sp.err} ok={sp.saved && "Протоколът е записан и осчетоводен."} /></div>
      <div className="text-[13px] leading-snug text-slate-900 print:text-[10.5pt]">
        <div className="border-b-2 border-slate-900 pb-3 text-center">
          <p className="text-2xl font-bold tracking-wide">ПРОТОКОЛ</p>
          <p className="text-sm">по чл. 117, ал. 1 от ЗДДС</p>
          <p className="mt-2">№ <b className="tabular-nums">{p.number}</b> от <b>{d(p.date)}</b></p>
        </div>
        <div className="border-b border-slate-300 py-3">
          <p className="font-bold">{c.name || "…………………"}</p>
          <p>ЕИК: {c.eik || "…………"} · ДДС №: {c.vat_no || "…………"}</p>
          <p>Адрес: {c.address || "…………………………"}</p>
        </div>
        <p className="mt-3">Основание за начисляване на данъка: <b>{k.basis}</b>{p.kind === "personal" ? " (данъчна основа по чл. 27, ал. 4 ЗДДС)" : " (корекция на ползван данъчен кредит)"}.</p>
        <table className="mt-3 w-full border-collapse text-left">
          <thead><tr className="border-b border-slate-900 text-[11px] uppercase text-slate-600"><th className="py-1.5 pr-2">Описание</th><th className="py-1.5 pr-2 text-right">Данъчна основа</th><th className="py-1.5 pr-2 text-right">Ставка</th><th className="py-1.5 text-right">ДДС</th></tr></thead>
          <tbody><tr className="border-b border-slate-200"><td className="py-2 pr-2">{p.description}{p.note ? ` (${p.note})` : ""}</td><td className="py-2 pr-2 text-right tabular-nums">{money(p.base)}</td><td className="py-2 pr-2 text-right">{p.vat_rate}%</td><td className="py-2 text-right tabular-nums">{money(p.vat)}</td></tr></tbody>
        </table>
        <p className="mt-2"><span className="text-slate-600">Словом (ДДС):</span> <b>{amountInWords(p.vat)}</b></p>
        <p className="mt-3 text-[12px] text-slate-600">Протоколът се вписва в дневника за продажбите за {String(m).padStart(2, "0")}.{y} г. като документ вид 09: основата в кл. 11{p.vat_rate === 9 ? " (13)" : ""}, данъкът в кл. {p.kind === "personal" ? "23" : p.vat_rate === 9 ? "24" : "21"}.</p>
        <div className="mt-12 grid grid-cols-2 gap-10">
          <div />
          <div><div className="border-t border-slate-500 pt-1 text-[12px]">Съставил: {c.manager}</div></div>
        </div>
      </div>
      <div className="mt-8 space-y-4 print:hidden">
        <Entries entries={entries} />
        {locked ? <p className="text-sm text-amber-800">ДДС месецът е приключен, затова протоколът не може да се променя.</p> : (
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Промени протокола</h2><ConfirmDelete small action={deleteVatProtocol} fields={{ id: p.id }} label="Изтрий" warning="Протоколът и записите му ще се изтрият." /></div>
            <ProtocolForm v={p} today={NOW.date} />
          </Card>
        )}
      </div>
    </PrintSheet>
  );
}
