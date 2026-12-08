import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader, StatTile } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteParty } from "@/lib/edit-actions";
import Notice from "@/components/Notice";
import { listPartiesFull } from "@/lib/queries";
import { db } from "@/lib/db";
import { partyDuplicates, recentMerges } from "@/lib/parties";
import { mergeAllDuplicates } from "@/lib/party-actions";

export const dynamic = "force-dynamic";

export default async function Parties({ searchParams }: { searchParams: Promise<{ saved?: string; deleted?: string; q?: string; merged?: string }> }) {
  const sp = await searchParams;
  const all = await listPartiesFull();
  const pg = await db();
  const dups = await partyDuplicates(pg);
  const merges = await recentMerges(pg);
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = q ? all.filter((p) => [p.name, p.eik, p.vat_no, p.mol, p.iban, p.phone, p.email].some((x) => (x ?? "").toLowerCase().includes(q))) : all;
  return (
    <>
      <PageHeader title="Клиенти и доставчици" subtitle="Фирмите, с които работите" action={<ButtonLink href="/parties/new"><Plus size={18} />Нова фирма</ButtonLink>} />
      <Notice ok={(sp.saved && "Запазено.") || (sp.deleted && "Фирмата е изтрита.") || (sp.merged !== undefined && `Обединени: ${sp.merged} повтарящи се записа. Документите им са при основната фирма.`)} />
      {merges.length > 0 && (
        <details className="mb-5 rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200">
          <summary className="cursor-pointer font-medium">Обединени повтарящи се фирми ({merges.length})</summary>
          <ul className="mt-2 space-y-1 text-slate-700">{merges.map((m, k) => <li key={k}><Link href={`/parties/${m.keep_id}`} className="font-medium text-sky-700 hover:underline">{m.keep_name}</Link> ← {m.dropped.map((d) => `„${d}“`).join(", ")}</li>)}</ul>
        </details>
      )}
      {dups.length > 0 && (
        <Card className="mb-5 border-l-4 border-amber-400 p-5">
          <p className="font-semibold">Има {dups.length} {dups.length === 1 ? "фирма, записана" : "фирми, записани"} повече от веднъж</p>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">{dups.map((g) => <li key={g[0].id}><b>{g[0].name}</b>{g[0].eik ? ` (ЕИК ${g[0].eik})` : ""}: също {g.slice(1).map((r) => `„${r.name}“`).join(", ")}</li>)}</ul>
          <form action={mergeAllDuplicates} className="mt-3"><button className="h-10 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white hover:bg-amber-600">Обедини ги</button><span className="ml-3 text-xs text-slate-600">Фактурите, плащанията и записите минават към първата; липсващите данни ѝ се допълват.</span></form>
        </Card>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label="Фирми" value={list.length} tone="sky" />
        <StatTile label="От ЕС и чужбина" value={list.filter((p) => p.country !== "BG").length} tone="indigo" />
        <StatTile label="С фактури" value={list.filter((p) => p.invoices > 0).length} tone="emerald" />
      </div>
      <form className="mb-4 flex gap-2"><input name="q" defaultValue={sp.q ?? ""} placeholder="Търси по име, ЕИК, ДДС номер, МОЛ, IBAN или телефон" className="h-11 flex-1 rounded-xl bg-white px-4 text-sm ring-1 ring-slate-200" /><button className="h-11 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Търси</button></form>
      {list.length === 0 && <Card className="p-5 text-sm text-slate-600">{q ? "Няма фирма, която да съвпада с търсенето." : "Още няма фирми."}</Card>}
      <Card className="divide-y divide-slate-100">
        {list.map((p) => (
          <div key={p.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50/70 md:pr-4">
          <Link href={`/parties/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
            <span className={"hidden h-10 w-10 shrink-0 place-items-center rounded-xl sm:grid " + (p.country !== "BG" ? "bg-indigo-50 text-indigo-700" : "bg-sky-50 text-sky-700")}><Building2 size={18} /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{p.name}</p>
              <p className="truncate text-sm text-slate-500">{[p.eik && `ЕИК ${p.eik}`, p.vat_no, p.phone].filter(Boolean).join(" · ") || "без ЕИК"} · {p.invoices} фактури</p>
            </div>
            {p.country !== "BG" && <Badge tone="sky">ЕС</Badge>}
          </Link>
          <RowMenu label={`Действия за ${p.name}`} actions={partyActions(p)} />
          </div>
        ))}
      </Card>
    </>
  );
}

function partyActions(p: { id: number; name: string; invoices: number }): RowAction[] {
  const a: RowAction[] = [
    { label: "Отвори и редактирай", href: `/parties/${p.id}`, icon: "edit" },
    { label: "Справка", href: `/parties/${p.id}/statement`, icon: "view", primary: true },
    { label: "Потвърдително писмо", href: `/parties/${p.id}/statement?letter=1`, icon: "print" },
  ];
  if (p.invoices === 0) a.push({ label: "Изтрий", action: deleteParty, fields: { id: p.id }, danger: true, confirm: `Фирмата „${p.name}“ ще се изтрие.` });
  return a;
}
