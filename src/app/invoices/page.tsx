import Link from "next/link";
import ExcelLink from "@/components/ExcelLink";
import { Plus, ArrowDownLeft, ArrowUpRight, Camera } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader, StatTile, cx } from "@/components/ui";
import { NOW } from "@/lib/queries";
import { listInvoices } from "@/lib/queries";
import Notice from "@/components/Notice";
import { catLabel } from "@/lib/accounts";
import { money, shortDate } from "@/lib/format";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteInvoice } from "@/lib/edit-actions";

export const dynamic = "force-dynamic";

const statusUi = {
  paid: { label: "Платена", tone: "green" as const },
  open: { label: "Чака плащане", tone: "amber" as const },
  overdue: { label: "Просрочена", tone: "red" as const },
};

export default async function Invoices({ searchParams }: { searchParams: Promise<{ tab?: string; deleted?: string; annulled?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === "in" ? "in" : "out";
  const all = await listInvoices(tab, { withAnnulled: true });
  const list = all.filter((i) => !i.annulled);
  const annulledCount = all.length - list.length;
  const open = list.filter((i) => i.status !== "paid").reduce((s, i) => s + i.net + i.vat - i.paid, 0);
  const overdue = list.filter((i) => i.status === "overdue");
  const month = list.filter((i) => i.date.startsWith(NOW.date.slice(0, 7)));
  return (
    <>
      <PageHeader title="Фактури" subtitle="Всичко, което сте продали и купили"
        action={<div className="flex flex-wrap gap-2"><ExcelLink r="invoices" params={{ kind: tab }} />{tab === "in" && <ButtonLink href="/invoices/scan"><Camera size={18} />Снимай фактура</ButtonLink>}{tab === "in" && <ButtonLink href="/einvoices?tab=in" variant="secondary">Е-фактура</ButtonLink>}<ButtonLink href={`/invoices/new?kind=${tab}`} variant={tab === "in" ? "secondary" : "primary"}><Plus size={18} />{tab === "out" ? "Нова фактура" : "На ръка"}</ButtonLink></div>} />

      <Notice ok={sp.deleted && "Фактурата е изтрита."} />
      {tab === "out" && annulledCount > 0 && <p className="mb-3 text-sm text-slate-500">Анулираните документи ({annulledCount}) остават в списъка, зачертани, за да няма пропуснати номера. Те не участват в сумите и в дневниците по ДДС.</p>}
      <div className="mb-4 inline-flex rounded-xl bg-slate-200/60 p-1">
        {([["out", "Издадени"], ["in", "Получени"]] as const).map(([k, l]) => (
          <Link key={k} href={`/invoices?tab=${k}`} className={cx("rounded-lg px-4 py-2 text-sm font-medium transition", tab === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</Link>
        ))}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile tone={tab === "out" ? "emerald" : "amber"} label={tab === "out" ? "Клиентите ви дължат" : "Остава да платите"} value={money(open)} hint={`${list.filter((i) => i.status !== "paid").length} неплатени`} />
        <StatTile tone="rose" label="Просрочени" value={money(overdue.reduce((s, i) => s + i.net + i.vat - i.paid, 0))} hint={overdue.length ? `${overdue.length} ${overdue.length === 1 ? "фактура" : "фактури"}` : "няма просрочени"} />
        <div className="col-span-2 md:col-span-1"><StatTile tone="sky" label={tab === "out" ? "Продажби този месец" : "Покупки този месец"} value={money(month.reduce((s, i) => s + i.net, 0))} hint={`без ДДС · ${month.length} документа`} /></div>
      </div>

      <Card className="divide-y divide-slate-100">
        {all.map((i) => {
          const s = i.annulled ? { label: "Анулирана", tone: "red" as const } : i.doc_type === "credit" ? { label: "Намалява фактура", tone: "slate" as const } : statusUi[i.status]; const Icon = i.kind === "out" ? ArrowUpRight : ArrowDownLeft;
          return (
            <div key={i.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50/70 md:gap-3 md:pr-4">
              <Link href={`/invoices/${i.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:gap-4 md:px-5">
              <div className={cx("hidden h-10 w-10 shrink-0 place-items-center rounded-xl sm:grid", i.kind === "out" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}><Icon size={18} /></div>
              <div className="min-w-0 flex-1">
                <p className={cx("truncate font-medium text-slate-900", i.annulled && "text-slate-400 line-through")}><span className="mr-2 font-mono text-sm font-semibold text-slate-500 tabular-nums">№ {i.number}</span>{i.party}</p>
                <p className="break-words text-sm text-slate-500">{i.doc_type === "credit" ? "Кредитно известие · " : i.doc_type === "debit" ? "Дебитно известие · " : ""}{i.description} · {catLabel(i.kind, i.category)}</p>
                <div className="mt-1.5 flex items-center gap-2 sm:hidden"><Badge tone={s.tone}>{s.label}</Badge><span className="text-xs text-slate-500">{shortDate(i.date)}</span></div>
              </div>
              <div className="hidden w-28 text-sm text-slate-500 md:block">
                <p>{shortDate(i.date)}</p><p className="text-xs">падеж {shortDate(i.due)}</p>
              </div>
              <div className="hidden sm:block"><Badge tone={s.tone}>{s.label}</Badge></div>
              <div className="text-right">
                <p className={cx("font-semibold tabular-nums", i.annulled && "text-slate-400 line-through")}>{money(i.net + i.vat)}</p>
                <p className="text-xs text-slate-500 tabular-nums">{i.rc_type ? "самоначисляване" : i.vat ? `ДДС ${money(i.vat)}` : "без ДДС"}</p>
              </div>
              </Link>
              <RowMenu actions={rowActions(i)} label={`Действия за ${i.number}`} slots={2} />
            </div>
          );
        })}
      </Card>
    </>
  );
}

function rowActions(i: Awaited<ReturnType<typeof listInvoices>>[number]): RowAction[] {
  const note = i.doc_type === "credit" || i.doc_type === "debit";
  const a: RowAction[] = [];
  if (i.annulled) return [{ label: "Отвори", href: `/invoices/${i.id}`, icon: "view", primary: true }, { label: "Печат", href: `/invoices/${i.id}/print`, icon: "print" }];
  if (!note && i.status !== "paid") a.push({ label: i.kind === "out" ? "Получих плащане" : "Платих", href: `/bank/new?invoice=${i.id}`, icon: "pay", primary: true });
  a.push({ label: "Отвори", href: `/invoices/${i.id}`, icon: "view" });
  if (i.kind === "out" || note) a.push({ label: "Печат", href: `/invoices/${i.id}/print`, icon: "print", primary: i.kind === "out", pdfName: `${note ? (i.doc_type === "credit" ? "Кредитно известие" : "Дебитно известие") : "Фактура"} ${i.number} ${i.party}` });
  a.push({ label: "Редактирай", href: `/invoices/${i.id}/edit`, icon: "edit" });
  if (!note) {
    a.push({ label: i.kind === "out" ? "Кредитно известие" : "Получено кредитно известие", href: `/invoices/${i.id}/note?type=credit`, icon: "credit" });
    a.push({ label: "Дебитно известие", href: `/invoices/${i.id}/note?type=debit`, icon: "debit" });
    a.push({ label: i.kind === "out" ? "Изпиши от склада" : "Заприходи в склада", href: `/stock/move?type=${i.kind === "out" ? "sale" : "receipt"}&invoice=${i.id}`, icon: "stock" });
  }
  if (i.kind === "out") a.push({ label: "Електронна фактура (XML)", href: `/invoices/${i.id}/ubl`, icon: "download", external: true });
  if (i.rc_type) a.push({ label: "Протокол", href: `/invoices/${i.id}/protocol`, icon: "doc" });
  if (i.kind === "out") a.push({ label: "Анулирай", href: `/invoices/${i.id}?annul=1#annul`, icon: "delete" });
  else a.push({ label: "Изтрий", action: deleteInvoice, fields: { id: i.id }, danger: true, confirm: "Документът и счетоводните му записи ще се изтрият. Ако има плащания или известия, първо изтрийте тях." });
  return a;
}
