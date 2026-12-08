import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu from "@/components/RowMenu";
import { db } from "@/lib/db";
import { money, shortDate, todayIso } from "@/lib/format";
import { fiscalTotals } from "@/lib/fiscal";
import { FISCAL_SELECT, fiscalInvoiceChoices, type FiscalRow } from "@/lib/fiscal-db";
import FiscalForm from "./FiscalForm";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

export default async function FiscalReports({ searchParams }: { searchParams: Promise<{ err?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const rows = (await pg.query<FiscalRow>(`${FISCAL_SELECT} order by date_to desc, id desc`)).rows;
  // издадените фактури от последните месеци: формата показва тези в периода на отчета
  const today = todayIso();
  const choices = await fiscalInvoiceChoices(pg, `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`, today);
  return (
    <>
      <Link href="/vat" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />ДДС</Link>
      <PageHeader title="Отчети от касов апарат" subtitle="Месечните продажби през фискалното устройство: приход, каса и ДДС" />
      <Notice err={sp.err} ok={sp.deleted && "Отчетът е изтрит."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_460px] [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="font-semibold">Въведени отчети</h2>
          {rows.length === 0 ? <p className="mt-2 text-sm text-slate-500">Още няма. Най-лесно е да качите снимка или PDF на месечния (периодичен) отчет в „<Go href="/simple">Моят месец</Go>“ → „Документи за месеца“: програмата го разчита сама.</p> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {rows.map((r) => {
                const t = fiscalTotals(r.amounts);
                return (
                  <li key={r.id} className="flex items-center gap-2">
                    <Link href={`/vat/fiscal/${r.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 py-3 hover:bg-slate-50">
                      <span className="min-w-0"><span className="font-medium">{shortDate(r.date_from)} – {shortDate(r.date_to)} {r.date_to.slice(0, 4)}</span> {r.device && <Badge tone="sky">ФУ {r.device}</Badge>}
                        <span className="block text-xs text-slate-500">{r.first_block && `блокове ${r.first_block}–${r.last_block} · `}основа {money(t.base)} · ДДС {money(t.vat)}</span></span>
                      <b className="tabular-nums">{money(t.total)}</b>
                    </Link>
                    <RowMenu label={`Действия за отчет ${r.id}`} slots={1} actions={[{ label: "Отвори", href: `/vat/fiscal/${r.id}`, icon: "view", primary: true }]} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Нов отчет</h2>
            <FiscalForm account={rows[0]?.account} invoices={choices} />
          </Card>
          <Explain title="Какво става">
            Всеки месец разпечатайте от касовия апарат периодичен отчет за месеца и го въведете тук (или го качете като снимка/PDF). Програмата записва продажбите като
            Дт 501 Каса (4981 за платеното с карта и 4982 за платеното през Bolt, Glovo и Wolt: закриват се, когато терминалът или платформата преведе парите в банката; фактурите на платформите за комисионна се отбелязват като удържани от превода) / Кт приходи и Кт 4532 ДДС за продажбите, след като извади сторното. В дневника за продажби отчетът е документ вид 81.
            Продажбите, за които има и фактура, вече са в дневника: въведете ги в „от тях по фактури“, за да не се отчетат два пъти.
          </Explain>
        </div>
      </div>
    </>
  );
}
