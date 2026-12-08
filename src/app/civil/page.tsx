import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader, StatTile } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteCivil, payCivil } from "@/lib/civil-actions";
import { NOW } from "@/lib/queries";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { calcCivil } from "@/lib/civil";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Civil({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const rows = (await pg.query<{ id: number; name: string; description: string; date: string; amount: number; insured: boolean; paid_on: string | null }>(
    "select id, name, description, date::text, amount, insured, paid_on::text from civil_contracts order by date desc, id desc")).rows;
  return (
    <>
      <PageHeader title="Граждански договори" subtitle="Хонорари за конкретна работа, без трудов договор" action={<ButtonLink href="/civil/new"><Plus size={18} />Нов договор</ButtonLink>} />
      <Notice ok={sp.deleted && "Договорът е изтрит."} />
      {rows.length > 0 && <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile tone="violet" label="Договори" value={rows.length} hint={`${rows.filter((c) => c.date.startsWith(String(NOW.year))).length} през ${NOW.year} г.`} />
        <StatTile tone="violet" label="Хонорари общо" value={money(rows.reduce((s, c) => s + c.amount, 0))} hint="бруто по договорите" />
        <StatTile tone="rose" label="Неплатени" value={rows.filter((c) => !c.paid_on).length} hint={money(rows.filter((c) => !c.paid_on).reduce((s, c) => s + calcCivil(c.amount, c.insured).net, 0)) + " за изплащане"} />
      </div>}
      <Card className="divide-y divide-slate-100">
        {rows.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма граждански договори.</p>}
        {rows.map((c) => (
          <div key={c.id} className="flex items-center gap-2 pr-3 hover:bg-slate-50/70 md:pr-4">
          <Link href={`/civil/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{c.name}</p><p className="break-words text-sm text-slate-500">{c.description} · {shortDate(c.date)} {c.date.slice(0, 4)}</p></div>
            <div className="text-right"><p className="font-semibold tabular-nums">{money(c.amount)}</p>{c.paid_on ? <Badge tone="green">Платен</Badge> : <span className="text-xs text-slate-500">за плащане {money(calcCivil(c.amount, c.insured).net)}</span>}</div>
          </Link>
          <RowMenu label={`Действия за ${c.name}`} slots={1} actions={[
            { label: "Отвори и печат", href: `/civil/${c.id}`, icon: "print", primary: true },
            ...(c.paid_on ? [] : [
              { label: `Платено днес (${money(calcCivil(c.amount, c.insured).net)})`, action: payCivil, fields: { id: c.id, date: NOW.date }, icon: "pay", confirm: "Записваме плащането към изпълнителя и данъците към НАП с днешна дата." },
              { label: "Изтрий", action: deleteCivil, fields: { id: c.id }, danger: true, confirm: "Договорът и записите му ще се премахнат." },
            ] as RowAction[]),
          ]} />
          </div>
        ))}
      </Card>
    </>
  );
}
