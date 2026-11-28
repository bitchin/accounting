import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import CompanyFields from "@/components/CompanyFields";
import { createCompany } from "@/lib/company-actions";

export default async function NewCompany({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Link href="/companies" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Фирми</Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight md:text-3xl">Нова фирма</h1>
      <Notice err={sp.err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5 md:p-6">
          <form action={createCompany} className="space-y-5">
            <CompanyFields c={{ vat_registered: false }} />
            <button className="h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700 sm:w-auto sm:px-8">Създай и отвори</button>
          </form>
        </Card>
        <Explain title="Какво ще стане">
          Създаваме празна фирма със сметкоплан. След това добавяте фактури, банкови плащания и служители както обикновено. Банката, IBAN и останалите данни можете да попълните по-късно в „Данни за фирмата“.
        </Explain>
      </div>
    </>
  );
}
