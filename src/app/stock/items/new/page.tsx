import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ItemForm from "../ItemForm";

export default async function NewItem({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/stock" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Склад</Link>
      <PageHeader title="Нов артикул" subtitle="Стока, материал или продукция, които искате да следите в склада" />
      <Notice err={sp.err} />
      <Card className="p-5"><ItemForm /></Card>
    </div>
  );
}
