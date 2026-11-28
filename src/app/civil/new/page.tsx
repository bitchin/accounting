import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Explain } from "@/components/ui";
import Notice from "@/components/Notice";
import { NOW } from "@/lib/queries";
import CivilForm from "../CivilForm";

export default async function NewCivil({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Link href="/civil" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Граждански договори</Link>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-3xl">Нов граждански договор</h1>
      <Notice err={sp.err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <CivilForm today={NOW.date} />
        <Explain title="Кога се ползва">
          Граждански договор сключвате с човек, който свършва конкретна работа, без да е на трудов договор: ремонт, превод, консултация. От сумата се приспадат 25% разходи по закон. От остатъка се удържат осигуровки и 10% данък, които фирмата внася до 25-о число на следващия месец.
        </Explain>
      </div>
    </>
  );
}
