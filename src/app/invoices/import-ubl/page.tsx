import Link from "next/link";
import { ArrowLeft, FileUp } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { importUbl } from "@/lib/ubl-actions";
import { EXPENSE_CATS } from "@/lib/accounts";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function ImportUbl({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Link href="/invoices?tab=in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Фактури</Link>
      <PageHeader title="Електронна фактура от доставчик" subtitle="Качете XML файла (UBL / Peppol), който сте получили, и той ще се запише като покупка" />
      <Notice err={sp.err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5">
          <form action={importUbl} className="space-y-4">
            <label className="block text-sm font-medium">XML файл
              <input type="file" name="file" accept=".xml,application/xml,text/xml" required className="mt-1.5 block w-full rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:font-semibold file:text-emerald-800" />
            </label>
            <label className="block text-sm font-medium">За какво е разходът
              <select name="category" defaultValue="other" className={input + " mt-1.5"}>{EXPENSE_CATS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
            </label>
            <label className="block text-sm font-medium">Ако доставчикът е от друга държава в ЕС и няма ДДС
              <select name="rc_type" defaultValue="services" className={input + " mt-1.5"}>
                <option value="services">Услуги, с протокол по чл. 117 (самоначисляване)</option>
                <option value="vop">Стоки (ВОП), с протокол по чл. 117</option>
                <option value="none">Без самоначисляване</option>
              </select>
            </label>
            <button className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><FileUp size={18} />Прочети и запиши</button>
          </form>
        </Card>
        <Explain title="Какво става">
          Програмата прочита доставчика, номера, датата и всеки ред с количество, цена и ДДС. Ако доставчикът е нов, се добавя сам. Фактурата се осчетоводява веднага и отива в дневника за покупките. После можете да я редактирате или изтриете. Ако сумата във файла не съвпада с изчислената, ще видите предупреждение.
        </Explain>
      </div>
    </>
  );
}
