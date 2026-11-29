import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { NOW } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import { PROTOCOL_KIND, type ProtocolKind } from "@/lib/vat-protocols";
import ProtocolForm from "./ProtocolForm";

export const dynamic = "force-dynamic";

export default async function VatProtocols({ searchParams }: { searchParams: Promise<{ err?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const rows = (await pg.query<{ id: number; kind: ProtocolKind; number: string; date: string; description: string; base: number; vat: number }>(
    "select id, kind, number, date::text, description, base, vat from vat_protocols order by date desc, id desc")).rows;
  return (
    <>
      <Link href="/vat" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />ДДС</Link>
      <PageHeader title="Протоколи за начисляване на ДДС" subtitle="Лични нужди, безвъзмездно предоставяне, брак и липси (чл. 117 ЗДДС)" />
      <Notice err={sp.err} ok={sp.deleted && "Протоколът е изтрит."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px] [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="font-semibold">Съставени протоколи</h2>
          {rows.length === 0 ? <p className="mt-2 text-sm text-slate-500">Още няма. Протокол се съставя, когато нещо, за което сте приспаднали ДДС, се ползва лично, се подарява или се бракува.</p> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/vat/protocols/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-slate-50">
                    <span className="min-w-0"><span className="font-medium">№ {r.number}</span> <Badge tone={r.kind === "personal" ? "sky" : "amber"}>{PROTOCOL_KIND[r.kind].short}</Badge>
                      <span className="block text-xs text-slate-500">{shortDate(r.date)} {r.date.slice(0, 4)} · {r.description} · основа {money(r.base)}</span></span>
                    <b className="tabular-nums">ДДС {money(r.vat)}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Нов протокол</h2>
            <ProtocolForm today={NOW.date} />
          </Card>
          <Explain title="Какво става">
            Програмата начислява ДДС върху основата (Дт избраната сметка / Кт 4532 ДДС за продажбите) и вписва протокола в дневника за продажбите за месеца като документ вид 09.
            При лични нужди данъкът е в клетка 23 на декларацията, а при брак и липси в клетка 21. Ако разходът е за сметка на служител, изберете 425 и после удържете сумата от него.
          </Explain>
        </div>
      </div>
    </>
  );
}
