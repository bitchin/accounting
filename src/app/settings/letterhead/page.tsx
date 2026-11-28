import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { letterheadView } from "@/lib/letterhead";
import { saveLetterheadAction } from "@/lib/letterhead-actions";
import LetterheadForm from "./LetterheadForm";

export const dynamic = "force-dynamic";

export default async function LetterheadPage({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const v = await letterheadView();
  return (
    <>
      <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Настройки</Link>
      <PageHeader title="Бланка за документите" subtitle="Лого, цвят и данни на фирмата върху договори, фактури, ордери и писма: при печат, в PDF и в Word" />
      <Notice err={sp.err} ok={sp.saved && "Бланката е запазена. Вече се вижда на документите."} />
      <LetterheadForm initial={v} action={saveLetterheadAction} />
    </>
  );
}
