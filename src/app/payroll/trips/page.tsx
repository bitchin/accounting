import Link from "next/link";
import { Plane } from "lucide-react";
import { Badge, Card, Explain, PageHeader, StatTile } from "@/components/ui";
import Notice from "@/components/Notice";
import { db } from "@/lib/db";
import { listTrips, tripCost } from "@/lib/payroll-more";
import { listEmployees, NOW } from "@/lib/queries";
import { money, shortDate } from "@/lib/format";
import TripForm from "./TripForm";

export const dynamic = "force-dynamic";

export default async function Trips({ searchParams }: { searchParams: Promise<{ err?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  const [trips, emps] = await Promise.all([listTrips(pg), listEmployees()]);
  const open = trips.filter((t) => !t.report_date);
  return (
    <>
      <PageHeader title="Командировки" subtitle="Заповед, аванс, авансов отчет и осчетоводяване" />
      <Notice err={sp.err} ok={sp.deleted && "Командировката е изтрита."} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile tone="sky" label="Командировки" value={trips.length} hint={`${trips.filter((t) => t.date_from.startsWith(String(NOW.year))).length} през ${NOW.year} г.`} />
        <StatTile tone="amber" label="Неотчетени" value={open.length} hint={money(open.reduce((s, t) => s + (t.advance_payment_id ? t.advance : 0), 0)) + " дадени аванси"} />
        <StatTile tone="violet" label="Разходи общо" value={money(trips.filter((t) => t.report_date).reduce((s, t) => s + tripCost(t).total, 0))} hint="по отчетените" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100 self-start">
          {trips.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма командировки.</p>}
          {trips.map((t) => (
            <Link key={t.id} href={`/payroll/trips/${t.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50/70 md:px-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><Plane size={18} /></span>
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.name} · {t.destination}</p><p className="truncate text-sm text-slate-500">№ {t.order_no} · {shortDate(t.date_from)} – {shortDate(t.date_to)} {t.date_to.slice(0, 4)}{t.purpose ? ` · ${t.purpose}` : ""}</p></div>
              <div className="text-right"><p className="font-semibold tabular-nums">{money(tripCost(t).total)}</p>{t.report_date ? <Badge tone="green">Отчетена</Badge> : <Badge tone="amber">Неотчетена</Badge>}</div>
            </Link>
          ))}
        </Card>
        <div className="space-y-4">
          <Card className="p-5"><h2 className="mb-3 font-semibold">Нова командировка</h2><TripForm emps={emps.filter((e) => !e.end_date || e.end_date >= NOW.date)} today={NOW.date} /></Card>
          <Explain title="Как се осчетоводява">
            Аванс: Дт 425 Подотчетни лица / Кт 501 Каса (или 503). При отчета: дневни Дт 609, квартирни, пътни и други Дт 602 / Кт 425. Разликата с аванса се доплаща на служителя или той я връща.
          </Explain>
        </div>
      </div>
    </>
  );
}
