import { ArrowDownLeft, ArrowUpRight, Plus } from "lucide-react";
import ExcelLink from "@/components/ExcelLink";
import Link from "next/link";
import { ButtonLink, Card, Explain, PageHeader, StatTile, cx } from "@/components/ui";
import RowMenu from "@/components/RowMenu";
import { deletePayment } from "@/lib/edit-actions";
import Notice from "@/components/Notice";
import { listPayments, saldo, NOW } from "@/lib/queries";
import { money, monthName, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Cash({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const sp = await searchParams;
  const [list, cash] = await Promise.all([listPayments("501"), saldo("501")]);
  const ym = NOW.date.slice(0, 7);
  const month = list.filter((p) => p.date.startsWith(ym));
  const inSum = month.filter((p) => p.direction === "in").reduce((s, p) => s + p.amount, 0);
  const outSum = month.filter((p) => p.direction === "out").reduce((s, p) => s + p.amount, 0);
  // наличност след всяко движение (касова книга)
  let run = cash;
  const rows = list.map((p) => { const after = run; run -= p.direction === "in" ? p.amount : -p.amount; return { ...p, after }; });
  const mn = monthName(NOW.month - 1).toLowerCase();
  return (
    <>
      <PageHeader title="Каса" subtitle="Пари в брой: касова книга" action={<div className="flex flex-wrap gap-2"><ExcelLink r="payments" params={{ acc: "501" }} /><ButtonLink href="/cash/new"><Plus size={18} />Плащане в брой</ButtonLink></div>} />
      <Notice ok={sp.deleted && "Плащането е изтрито, а записите му са премахнати."} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="В касата сега" value={<span className={cx(cash < 0 && "text-rose-700")}>{money(cash)}</span>} tone={cash < 0 ? "rose" : "emerald"} />
        <StatTile label={`Влезли през ${mn}`} value={<span className="text-emerald-700">+{money(inSum)}</span>} tone="sky" />
        <StatTile label={`Излезли през ${mn}`} value={`−${money(outSum)}`} tone="amber" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {rows.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма плащания в брой. Започнете с „Теглене в брой“ от банката или внасяне на капитал.</p>}
          {rows.map((p) => (
            <div key={p.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50/70 md:pr-4">
            <Link href={`/bank/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
              <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", p.direction === "in" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                {p.direction === "in" ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={p.party ? "truncate font-medium" : "break-words font-medium"}>{p.party ?? p.description}</p>
                <p className="break-words text-sm text-slate-500">{p.party ? p.description : "без фактура"} · {shortDate(p.date)}</p>
              </div>
              <div className="text-right">
                <p className={cx("font-semibold tabular-nums", p.direction === "in" && "text-emerald-700")}>{p.direction === "in" ? "+" : "−"}{money(p.amount)}</p>
                <p className="text-xs tabular-nums text-slate-500">остават {money(p.after)}</p>
              </div>
            </Link>
            <RowMenu label={`Действия за плащане ${p.id}`} actions={[
              { label: p.direction === "in" ? "ПКО (приходен ордер)" : "РКО (разходен ордер)", href: `/cash/order/${p.id}`, icon: "print", primary: true },
              { label: "Отвори и редактирай", href: `/bank/${p.id}`, icon: "edit" },
              { label: "Изтрий", action: deletePayment, fields: { id: p.id }, danger: true, confirm: p.invoice_number ? `Фактура ${p.invoice_number} отново ще стане неплатена.` : "Плащането и записите му ще се изтрият." },
            ]} />
            </div>
          ))}
        </Card>
        <Explain title="Как работи касата">
          Парите в брой влизат в касата, когато изтеглите от банката, получите плащане от клиент на ръка или собственикът внесе пари. Излизат, когато платите разход в брой или ги внесете обратно в банката. Касата никога не може да е на минус. Плащания от 10 000 лв. (5 112,92 €) нагоре се правят само по банка.
        </Explain>
      </div>
    </>
  );
}
