import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui";
import Notice from "@/components/Notice";
import PartyForm from "../PartyForm";

export default async function NewParty({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Link href="/parties" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Клиенти и доставчици</Link>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-3xl">Нова фирма</h1>
      <Notice err={sp.err} />
      <Card className="max-w-xl p-5 md:p-6"><PartyForm /></Card>
    </>
  );
}
