import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import { Badge, ButtonLink, Card, PageHeader, StatTile } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteParty } from "@/lib/edit-actions";
import Notice from "@/components/Notice";
import { listPartiesFull } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Parties({ searchParams }: { searchParams: Promise<{ saved?: string; deleted?: string; q?: string }> }) {
  const sp = await searchParams;
  const all = await listPartiesFull();
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = q ? all.filter((p) => [p.name, p.eik, p.vat_no, p.mol, p.iban, p.phone, p.email].some((x) => (x ?? "").toLowerCase().includes(q))) : all;
  return (
    <>
      <PageHeader title="Клиенти и доставчици" subtitle="Фирмите, с които работите" action={<ButtonLink href="/parties/new"><Plus size={18} />Нова фирма</ButtonLink>} />
      <Notice ok={(sp.saved && "Запазено.") || (sp.deleted && "Фирмата е изтрита.")} />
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
