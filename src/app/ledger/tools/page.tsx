import Link from "next/link";
import { ArrowLeft, ClipboardCheck, Landmark, RotateCcw, Users, Wand2, type LucideIcon } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const TOOLS: { href: string; title: string; text: string; icon: LucideIcon; tone: string }[] = [
  { href: "/ledger/checks", title: "Проверки на счетоводството", text: "Неравни записи, каса на минус, салда от грешната страна, ДДС срещу дневниците, документи без записи, неприключени години.", icon: ClipboardCheck, tone: "bg-emerald-50 text-emerald-700" },
  { href: "/ledger/recon?tab=parties", title: "Сверка с клиенти и доставчици", text: "Неплатените фактури срещу салдата по 411 и 401 за всеки контрагент, потвърдителни писма и отговорите по тях.", icon: Users, tone: "bg-sky-50 text-sky-700" },
  { href: "/ledger/recon?tab=bank", title: "Сверка на банка и каса", text: "Салдото в програмата срещу банковото извлечение или преброените пари в касата, с история на сверките.", icon: Landmark, tone: "bg-indigo-50 text-indigo-700" },
  { href: "/ledger/bulk", title: "Масови корекции", text: "Търсене на редове по сметка, вид документ и текст. Прехвърляне с един запис, смяна на сметката, сторно на много записи.", icon: Wand2, tone: "bg-violet-50 text-violet-700" },
  { href: "/ledger?tab=journal", title: "Сторно на запис", text: "От хронологичния регистър: меню „⋯“ на записа → „Сторно“. Червено сторно или обратен запис, по желание веднага и верния запис.", icon: RotateCcw, tone: "bg-rose-50 text-rose-700" },
];

export default function Tools() {
  return (
    <>
      <Link href="/ledger" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Счетоводство</Link>
      <PageHeader title="Инструменти за счетоводителя" subtitle="Корекции, сверки и проверки преди приключване и подаване" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {TOOLS.map((t) => (
          <Link key={t.href} href={t.href}>
            <Card className="flex h-full gap-4 p-5 transition hover:ring-emerald-300">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${t.tone}`}><t.icon size={20} /></span>
              <span className="min-w-0"><span className="block font-semibold">{t.title}</span><span className="mt-1 block text-sm text-slate-600">{t.text}</span></span>
            </Card>
          </Link>
        ))}
      </div>
      <div className="mt-6">
        <Explain title="Кога кое да ползвам">
          Преди подаване на ДДС и при годишното приключване пуснете <b>проверките</b>. Те показват къде да се търси. Грешка в отворен месец се поправя в самия документ. Грешка в заключен или подаден месец се поправя със <b>сторно</b> и нов запис с дата в отворения период. Ако много записи са на грешна сметка, <b>масовите корекции</b> ги прехвърлят наведнъж. Всяко действие се записва в дневника на действията.
        </Explain>
      </div>
    </>
  );
}
