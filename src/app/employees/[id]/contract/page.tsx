import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCompany, getEmployee } from "@/lib/queries";
import { longDate, money } from "@/lib/format";
import PrintButton from "@/components/PrintButton";
import Letterhead, { CompanySign } from "@/components/Letterhead";

export const dynamic = "force-dynamic";

export default async function Contract({ params }: { params: Promise<{ id: string }> }) {
  const company = await getCompany();
  const e = await getEmployee(Number((await params).id));
  if (!e) notFound();
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/employees/${e.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />{e.name}</Link>
        <PrintButton name={`Трудов договор ${e.name}`} />
      </div>
      <article className="mx-auto max-w-2xl rounded-2xl bg-white p-6 text-[15px] leading-relaxed shadow-sm ring-1 ring-slate-200 md:p-10 print:shadow-none print:ring-0">
        <Letterhead />
        <p className="text-center text-lg font-semibold">ТРУДОВ ДОГОВОР</p>
        <p className="text-center text-sm text-slate-500">№ {String(e.id).padStart(4, "0")} / {longDate(e.start_date)}</p>
        <p className="mt-6">Днес, в гр. София, между:</p>
        <p className="mt-2"><b>{company.name}</b>, ЕИК {company.eik}, представлявано от управителя{company.manager ? ` ${company.manager}` : ""}, наричано по-долу „Работодател“, и</p>
        <p className="mt-2"><b>{e.name}</b>, ЕГН {e.egn.slice(0, 6)}****, наричан(а) по-долу „Служител“,</p>
        <p className="mt-2">на основание чл. 67, ал. 1, т. 1 от Кодекса на труда се сключи настоящият договор:</p>
        <ol className="mt-4 list-decimal space-y-2 pl-5">
          <li>Работодателят възлага, а Служителят приема да изпълнява длъжността <b>„{e.role}“</b>.</li>
          <li>Договорът е безсрочен, със срок за изпитване 6 месеца в полза на Работодателя.</li>
          <li>Служителят постъпва на работа на <b>{longDate(e.start_date)}</b>.</li>
          <li>Работното време е {e.hours} часа дневно, 5 дни в седмицата.</li>
          <li>Основното месечно възнаграждение е <b>{money(e.gross)}</b> бруто, изплащано до последния работен ден на следващия месец.</li>
          <li>Служителят има право на {e.leave_per_year} работни дни платен годишен отпуск.</li>
          <li>Срокът на предизвестие при прекратяване е 30 дни.</li>
        </ol>
        <div className="mt-12 grid grid-cols-2 gap-8 text-sm">
          <div className="flex flex-col justify-end"><CompanySign /><div className="border-t border-slate-400 pt-1">Работодател{company.manager ? `: ${company.manager}` : ""}</div></div>
          <div className="flex flex-col justify-end"><div className="border-t border-slate-400 pt-1">Служител: {e.name}</div></div>
        </div>
        <p className="mt-8 text-xs text-slate-400 print:hidden">Шаблонът е примерен и трябва да се прегледа от юрист или счетоводител.</p>
      </article>
    </>
  );
}
