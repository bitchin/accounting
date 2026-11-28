import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import ConfirmDelete from "@/components/ConfirmDelete";
import { accounts, getEntry, templates } from "@/lib/ledger";
import Notice from "@/components/Notice";
import { listPartiesFull, NOW } from "@/lib/queries";
import { deleteTemplate, saveManual } from "@/lib/ledger-actions";
import EntryForm from "../EntryForm";
import CostCenterSelect from "@/components/CostCenterSelect";

export const dynamic = "force-dynamic";

export default async function NewEntry({ searchParams }: { searchParams: Promise<{ copy?: string; storno?: string }> }) {
  const sp = await searchParams;
  const [accs, tpls, parties, src] = await Promise.all([accounts(), templates(), listPartiesFull(), sp.copy ? getEntry(Number(sp.copy)) : null]);
  // копие на съществуващ запис (напр. след сторно: въвеждате верния запис на мястото на сторнирания)
  const initial = src && src.doc_type !== "storno"
    ? { date: NOW.date, description: sp.storno ? `Корекция на запис № ${src.id}: ${src.description}` : src.description, doc_no: src.doc_no ?? "", party_id: src.party_id, lines: src.lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit })) }
    : { date: NOW.date, lines: [] };
  return (
    <>
      <Link href="/ledger?tab=journal" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Счетоводство</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">Ръчно контиране</h1>
      <Notice ok={sp.storno && `Запис № ${sp.copy} е сторниран (сторно № ${sp.storno}). По-долу е копие на стария запис: поправете сметките или сумите и запазете верния запис.`} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <EntryForm mode="manual" action={saveManual} accounts={accs} parties={parties.map((p) => ({ id: p.id, name: p.name }))} templates={tpls} extra={<CostCenterSelect />} initial={initial} />
        <div className="space-y-4">
          <Explain title="Кога се ползва">
            Фактурите, плащанията, заплатите и амортизациите се осчетоводяват сами. Ръчно се записва това, за което няма документ в програмата: лихви, корекции, начисления, приспадане на аванси. Всеки ред е или дебит, или кредит, а общите суми трябва да са равни.
          </Explain>
          {tpls.length > 0 && (
            <Card className="p-5">
              <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Шаблони</h2><Link href="/ledger/recurring" className="text-sm font-semibold text-emerald-700 hover:underline">Повтаряй по график</Link></div>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {tpls.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0 truncate">{t.name}</span>
                    <ConfirmDelete small action={deleteTemplate} fields={{ id: t.id }} label="Изтрий шаблона" warning="Изтриване?" />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
