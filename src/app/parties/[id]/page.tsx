import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { mergeInto } from "@/lib/party-actions";
import { listPartiesFull } from "@/lib/queries";
import { deleteParty } from "@/lib/edit-actions";
import PartyForm from "../PartyForm";
import ViesCheck from "@/components/ViesCheck";
import { db } from "@/lib/db";
import { cachedVies } from "@/lib/vies";

export const dynamic = "force-dynamic";

export default async function PartyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; merged?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const all = await listPartiesFull();
  const p = all.find((x) => x.id === Number(id));
  if (!p) notFound();
  return (
    <>
      <Link href="/parties" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Клиенти и доставчици</Link>
      <h1 className="mb-3 text-2xl font-semibold tracking-tight md:text-3xl">{p.name}</h1>
      <div className="mb-6 flex flex-wrap gap-2">
        <Link href={`/parties/${p.id}/statement`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Справка: вземания и задължения</Link>
        <Link href={`/parties/${p.id}/statement?letter=1`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Потвърдително писмо</Link>
      </div>
      <Notice err={sp.err} ok={sp.merged && "Фирмите са обединени: документите на другата са вече тук."} />
      <Card className="max-w-xl p-5 md:p-6"><PartyForm p={p} /></Card>
      {p.vat_no && (
        <Card className="mt-6 max-w-xl p-5">
          <h2 className="font-semibold">Проверка на ДДС номера</h2>
          <p className="mb-3 mt-1 text-sm text-slate-600">{p.country === "BG" ? "Проверете дали фирмата е регистрирана по ДДС." : "Преди продажба без ДДС (ВОД) номерът на клиента трябва да е активен във VIES. Пазете доказателство за проверката."}</p>
          <ViesCheck partyId={p.id} initial={await cachedVies(await db(), p.vat_no)} />
        </Card>
      )}
      <Card className="mt-6 max-w-xl p-5">
        <h2 className="font-semibold">Същата фирма е записана втори път?</h2>
        <p className="mb-3 mt-1 text-sm text-slate-600">Изберете другия запис: фактурите, плащанията и записите му минават тук, а той се изтрива.</p>
        <form action={mergeInto} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={p.id} />
          <select name="other" className="h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm ring-1 ring-slate-200">{all.filter((x) => x.id !== p.id).map((x) => <option key={x.id} value={x.id}>{x.name}{x.eik ? ` · ЕИК ${x.eik}` : ""} · {x.invoices} ф-ри</option>)}</select>
          <button className="h-10 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Обедини с тази</button>
        </form>
      </Card>
      <div className="mt-6 max-w-xl">
        {p.invoices === 0 ? <ConfirmDelete action={deleteParty} fields={{ id: p.id }} label="Изтрий фирмата" />
          : <p className="text-sm text-slate-500">Фирмата има {p.invoices} фактури, затова не може да се изтрие. Промените в името и номерата важат и за старите фактури.</p>}
      </div>
    </>
  );
}
