import { AlarmClock, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CheckCircle2, Landmark, Plus, Upload } from "lucide-react";
import ExcelLink from "@/components/ExcelLink";
import Link from "next/link";
import { ButtonLink, Card, PageHeader, StatTile, cx } from "@/components/ui";
import RowMenu from "@/components/RowMenu";
import { deletePayment } from "@/lib/edit-actions";
import { rematchBank } from "@/lib/rematch-actions";
import Notice from "@/components/Notice";
import { listPayments, NOW } from "@/lib/queries";
import { listBankAccounts } from "@/lib/banking";
import { money, monthName, shortDate } from "@/lib/format";
import { accountName } from "@/lib/accounts";

export const dynamic = "force-dynamic";

type Kind = "linked" | "open" | "pos" | "other";
const KIND: Record<Kind, { chip: string; label: string; dot: string; border: string; badge: string }> = {
  linked: { chip: "Свързани с фактура", label: "свързано", dot: "bg-emerald-500", border: "border-emerald-400", badge: "bg-emerald-50 text-emerald-800" },
  open: { chip: "За свързване", label: "за свързване", dot: "bg-amber-500", border: "border-amber-400", badge: "bg-amber-50 text-amber-800" },
  pos: { chip: "Терминал и платформи", label: "терминал", dot: "bg-violet-500", border: "border-violet-300", badge: "bg-violet-50 text-violet-800" },
  other: { chip: "Други (данъци, заплати…)", label: "друго", dot: "bg-slate-400", border: "border-slate-200", badge: "bg-slate-100 text-slate-700" },
};

export default async function Bank({ searchParams }: { searchParams: Promise<{ imported?: string; deleted?: string; acc?: string; unmatched?: string; p?: string; f?: string; rematched?: string; linked?: string; pos?: string; check?: string }> }) {
  const sp = await searchParams;
  const imported = sp.imported;
  const accounts = await listBankAccounts();
  const cur = accounts.find((a) => a.code === sp.acc) ?? accounts[0];
  const code = cur?.code ?? "503";
  const all = await listPayments(code);
  // ?unmatched=1&p=2026-10: само плащанията без фактура и без посочена сметка за месеца (от „Приключване на месеца“)
  // вид на всеки ред: свързан с фактура, за свързване, от картовия терминал или друго (данъци, заплати…)
  const kindOf = (x: (typeof all)[number]): Kind => x.invoice_id ? "linked" : !x.counter_account || x.counter_account === "498" ? "open"
    : x.counter_account === "4981" || x.counter_account === "4982" || (x.counter_account === "602" && /transaction fee/i.test(x.description)) ? "pos" : "other";
  const f: Kind | "all" = sp.unmatched ? "open" : (["linked", "open", "pos", "other"] as const).find((k) => k === sp.f) ?? "all";
  const inMonth = all.filter((x) => !sp.p || x.date.startsWith(sp.p));
  const counts = { all: inMonth.length, linked: 0, open: 0, pos: 0, other: 0 };
  for (const x of inMonth) counts[kindOf(x)]++;
  const list = f === "all" ? inMonth : inMonth.filter((x) => kindOf(x) === f);
  const ym = NOW.date.slice(0, 7);
  const nov = list.filter((p) => p.date.startsWith(ym));
  const inSum = nov.filter((p) => p.direction === "in").reduce((s, p) => s + p.amount, 0);
  const outSum = nov.filter((p) => p.direction === "out").reduce((s, p) => s + p.amount, 0);
  const mn = monthName(NOW.month - 1).toLowerCase();
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  return (
    <>
      <PageHeader title="Банка" subtitle={cur ? `${cur.name}${cur.iban ? ` · ${cur.iban}` : ""}` : "Разплащателна сметка в евро"} action={<div className="flex flex-wrap gap-2"><ExcelLink r="payments" params={{ acc: code }} /><ButtonLink href="/bank/import" variant="secondary"><Upload size={18} />Качи извлечение</ButtonLink><form action={rematchBank}><button className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50" title="Свързва вече качените плащания без фактура с фактурите (и тези, качени по-късно)"><ArrowLeftRight size={18} />Засечи отново с фактурите</button></form><ButtonLink href="/bank/pay-suppliers" variant="secondary">Плати доставчици</ButtonLink><ButtonLink href={`/bank/new?acc=${code}`}><Plus size={18} />Ново плащане</ButtonLink></div>} />
      {imported && <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100"><CheckCircle2 size={18} />Записах {imported} плащания от извлечението. Фактурите са отбелязани като платени.</div>}
      {sp.rematched !== undefined && <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-100"><p className="flex items-center gap-2 font-medium"><CheckCircle2 size={18} />Засичането мина: {sp.rematched} плащания са свързани с {sp.linked} фактури.</p>
        <p className="mt-1">{Number(sp.pos) > 0 && <>{sp.pos} реда са от картовия терминал (оборот от касовия апарат и такси) и вече не чакат фактура. </>}{Number(sp.check) > 0 ? <>{sp.check} плащания приличат на фирма с фактури, но сумата не съвпада точно: <Link href="/bank?unmatched=1" className="font-medium underline">прегледайте ги</Link> и изберете фактурите.</> : "Няма плащания за ръчна проверка."}</p></div>}
      {sp.unmatched && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-100">Показани са само плащанията, които още не са свързани с фактура или сметка. Отворете плащане и изберете към какво е. <Link href="/bank" className="font-medium underline">Покажи всички</Link></div>}
      <Notice ok={sp.deleted && "Плащането е изтрито, а записите му са премахнати."} />
      {accounts.length > 1 && (
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          {accounts.map((a) => (
            <Link key={a.code} href={`/bank?acc=${a.code}`} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm ring-1 transition", a.code === code ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>
              <span className="font-medium">{a.name}</span> <span className={cx("tabular-nums", a.code === code ? "text-slate-300" : "text-slate-500")}>{money(a.balance)}{a.currency !== "EUR" ? ` (${a.currency})` : ""}</span>
            </Link>
          ))}
        </div>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Наличност" value={money(cur?.balance ?? 0)} hint={accounts.length > 1 ? `общо във всички сметки ${money(total)}` : undefined} tone="emerald" />
        <StatTile label={`Постъпления през ${mn}`} value={<span className="text-emerald-700">+{money(inSum)}</span>} tone="sky" />
        <StatTile label={`Плащания през ${mn}`} value={`−${money(outSum)}`} tone="amber" />
      </div>
      <div className="mb-5 flex flex-wrap gap-2 text-sm">
        <Link href="/bank/accounts" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 font-medium ring-1 ring-slate-200 hover:bg-slate-50"><Landmark size={16} />Банкови сметки</Link>
        <Link href="/debtors" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 font-medium ring-1 ring-slate-200 hover:bg-slate-50"><AlarmClock size={16} />Длъжници и лихви</Link>
        <Link href="/offset" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 font-medium ring-1 ring-slate-200 hover:bg-slate-50"><ArrowLeftRight size={16} />Прихващане</Link>
      </div>
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 text-sm md:mx-0 md:px-0">
        {(["all", "open", "linked", "pos", "other"] as const).map((k) => {
          const q = new URLSearchParams({ ...(sp.acc ? { acc: sp.acc } : {}), ...(sp.p ? { p: sp.p } : {}), ...(k !== "all" ? { f: k } : {}) }).toString();
          return (
            <Link key={k} href={`/bank${q ? `?${q}` : ""}`} className={cx("inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 font-medium ring-1 transition", f === k ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>
              {k !== "all" && <span className={cx("h-2.5 w-2.5 rounded-full", KIND[k].dot)} />}{k === "all" ? "Всички" : KIND[k].chip}<span className={cx("tabular-nums", f === k ? "text-slate-300" : "text-slate-500")}>{counts[k]}</span>
            </Link>
          );
        })}
      </div>
      <Card className="divide-y divide-slate-100 overflow-hidden">
        {list.length === 0 && <p className="p-5 text-sm text-slate-500">{f === "open" ? "Няма плащания за свързване." : "Още няма плащания по тази сметка."}</p>}
        {list.map((p) => (
          <div key={p.id} className={cx("flex items-center gap-2 border-l-4 pr-3 transition hover:bg-slate-50/70 md:pr-4", KIND[kindOf(p)].border)}>
          <Link href={`/bank/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
            <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", p.direction === "in" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
              {p.direction === "in" ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cx("font-medium", p.party ? "truncate" : "break-words")}>{p.party ?? p.description}</p>
              <p className="flex min-w-0 items-center gap-2 text-sm text-slate-500"><span className={cx("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", KIND[kindOf(p)].badge)}>{kindOf(p) === "linked" ? `ф-ра ${p.invoice_number}` : kindOf(p) === "other" ? (p.counter_account === "46x" ? "заплати и осигуровки" : accountName(p.counter_account ?? "")) : p.counter_account === "4982" ? "платформа" : KIND[kindOf(p)].label}</span><span className="shrink-0">{shortDate(p.date)}</span></p>
              {p.party && p.description && <p className="mt-0.5 break-words text-xs text-slate-500">{p.description}</p>}
            </div>
            <p className={cx("font-semibold tabular-nums", p.direction === "in" && "text-emerald-700")}>{p.direction === "in" ? "+" : "−"}{money(p.amount)}</p>
          </Link>
          <RowMenu label={`Действия за плащане ${p.id}`} actions={[
            { label: "Отвори и редактирай", href: `/bank/${p.id}`, icon: "edit" },
            { label: "Изтрий", action: deletePayment, fields: { id: p.id }, danger: true, confirm: p.invoice_number ? `Фактура ${p.invoice_number} отново ще стане неплатена.` : "Плащането и записите му ще се изтрият." },
          ]} />
          </div>
        ))}
      </Card>
    </>
  );
}
