import Link from "next/link";
import { Repeat } from "lucide-react";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { hasRole } from "@/lib/access";
import { ensureRecurring } from "@/lib/recurring";
import { saveInvoiceSchedule } from "@/lib/recurring-actions";
import { input } from "@/lib/styles";
import DateInput from "@/components/DateInput";

/** „Повтаряй всеки месец“ за издадена фактура (наем, абонамент, поддръжка). */
export default async function RecurringInvoice({ id, date }: { id: number; date: string }) {
  const pg = await db();
  await ensureRecurring(pg);
  const [sched, canEdit] = await Promise.all([
    pg.query<{ id: number; day: number; active: boolean }>("select id, day, active from invoice_schedules where invoice_id=$1", [id]).then((r) => r.rows[0]),
    hasRole("accountant"),
  ]);
  if (sched) return (
    <Card className="flex items-center gap-3 p-4 text-sm">
      <Repeat size={18} className={sched.active ? "text-emerald-600" : "text-slate-400"} />
      <span className="flex-1">{sched.active ? `Повтаря се всеки месец на ${sched.day}-о число.` : "Повтарянето е спряно."}</span>
      <Link href="/ledger/recurring" className="font-semibold text-emerald-700 hover:underline">Графици</Link>
    </Card>
  );
  if (!canEdit) return null;
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
  return (
    <Card className="p-5">
      <details>
        <summary className="flex cursor-pointer items-center gap-2 font-semibold"><Repeat size={18} />Повтаряй всеки месец</summary>
        <p className="mt-2 text-sm text-slate-600">Всеки месец се издава нова фактура със същите редове и нов номер. Подходящо за наем, абонамент, поддръжка.</p>
        <form action={saveInvoiceSchedule} className="mt-3 grid grid-cols-2 gap-3">
          <input type="hidden" name="invoice_id" value={id} />
          <label className="text-sm">Число от месеца<input name="day" type="number" min={1} max={31} defaultValue={d} className={input + " mt-1"} /></label>
          <label className="text-sm">Падеж след, дни<input name="due_days" type="number" min={0} max={180} defaultValue={14} className={input + " mt-1"} /></label>
          <label className="text-sm">Първа нова<DateInput name="start_date" defaultValue={next} required className={input + " mt-1"} /></label>
          <label className="text-sm">До <span className="text-slate-400">(по желание)</span><DateInput name="end_date" className={input + " mt-1"} /></label>
          <button className="col-span-2 h-11 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800">Започни повтарянето</button>
        </form>
      </details>
    </Card>
  );
}
