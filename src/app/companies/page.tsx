import Link from "next/link";
import { Building2, CheckCircle2, Plus, Settings } from "lucide-react";
import { ButtonLink, Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { activeCompanyId, allowedCompanies } from "@/lib/db";
import { switchCompany } from "@/lib/company-actions";

export const dynamic = "force-dynamic";

export default async function Companies({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const list = await allowedCompanies();
  const active = await activeCompanyId();
  return (
    <>
      <PageHeader title="Фирми" subtitle="Всяка фирма има отделни данни: фактури, банка, служители, ДДС" action={<ButtonLink href="/companies/new"><Plus size={18} />Нова фирма</ButtonLink>} />
      <Notice err={sp.err} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {list.map((c) => (
            <div key={c.id} className="flex items-center gap-3 p-4 md:px-5">
              <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", c.id === active ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600")}><Building2 size={18} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.name || "Без име"}{c.demo && <span className="ml-2 text-xs font-normal text-slate-500">примерни данни</span>}</p>
                <p className="text-sm text-slate-500">ЕИК {c.eik || "—"}</p>
              </div>
              {c.id === active ? (
                <span className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700"><CheckCircle2 size={16} />Отворена</span>
                  <Link href="/settings" aria-label="Данни за фирмата" className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Settings size={17} /></Link>
                </span>
              ) : (
                <form action={switchCompany}><input type="hidden" name="id" value={c.id} /><button className="h-10 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Отвори</button></form>
              )}
            </div>
          ))}
        </Card>
        <Explain title="Няколко фирми">
          Ако имате повече от една фирма или водите счетоводството на клиенти, добавете всяка поотделно. Данните им не се смесват. Отворената фирма се вижда горе вляво (на телефон: горе).
        </Explain>
      </div>
    </>
  );
}
