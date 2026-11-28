import Link from "next/link";
import { Card, Explain, PageHeader, Badge } from "@/components/ui";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { db } from "@/lib/db";
import { hasRole } from "@/lib/access";
import { allYearRates, ensurePayrollExt } from "@/lib/payroll-ext";
import { money } from "@/lib/format";
import { resetYearRates, saveTzpb, saveYearRates } from "@/lib/rates-actions";

export const dynamic = "force-dynamic";
const p = (x: number) => (x * 100).toFixed(2).replace(".", ",");
const e = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export default async function Rates({ searchParams }: { searchParams: Promise<{ y?: string; err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  await ensurePayrollExt(pg);
  const [years, can] = await Promise.all([allYearRates(pg), hasRole("accountant")]);
  const { tzpb } = (await pg.query<{ tzpb: number }>("select tzpb::float tzpb from payroll_ext_settings where id=1")).rows[0];
  const want = Number(sp.y) || new Date().getFullYear();
  const list = years.some((x) => x.rates.year === want) ? years : [{ rates: { ...years[0].rates, year: want, verified: false, note: `Нова година: попълнено със ставките за ${years[0].rates.year} г.` }, custom: false }, ...years];
  const F = ({ name, label, v }: { name: string; label: string; v: string }) => (
    <label className="block text-xs font-medium text-slate-600">{label}<input name={name} defaultValue={v} inputMode="decimal" disabled={!can} className={input + " mt-1 h-10"} /></label>
  );
  return (
    <>
      <PageHeader title="Ставки по години" subtitle="Осигуровки, максимален доход и минимална заплата за всяка година" />
      <Notice err={sp.err} ok={sp.saved && "Запазено. Новите ставки важат за неодобрените месеци; одобрените остават както са запазени."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold">ТЗПБ на фирмата</h2>
            <p className="mt-1 text-sm text-slate-500">Фонд „Трудова злополука и професионална болест“: от 0,4% до 1,1% според основната дейност (КИД). Плаща го само работодателят.</p>
            <form action={saveTzpb} className="mt-3 flex gap-2">
              <input type="hidden" name="year" value={want} />
              <input name="tzpb" defaultValue={p(tzpb)} inputMode="decimal" disabled={!can} aria-label="ТЗПБ, %" className={input + " h-11 w-28"} />
              <span className="self-center text-sm text-slate-500">%</span>
              {can && <button className="h-11 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>}
            </form>
          </Card>
          {list.map(({ rates: r, custom }) => (
            <Card key={r.year} className="p-5" id={`y${r.year}`}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{r.year} г.</h2>
                {r.verified ? <Badge tone="green">Проверени от счетоводител</Badge> : <Badge tone="amber">Непроверени</Badge>}
                {custom && <Badge tone="sky">Променени ръчно</Badge>}
              </div>
              {r.note && <p className="mt-1 text-sm text-amber-800">{r.note}</p>}
              {r.year === 2026 && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Вградените тавани се избират по месец: 2 111,64 € до юли и 2 300 € от август. Ако запишете настройки за 2026 г. тук, въведеният таван ще важи за всички месеци на годината. Проверете го за всеки месец преди одобрение.</p>}
              <form action={saveYearRates} className="mt-4 space-y-4">
                <input type="hidden" name="year" value={r.year} />
                <div>
                  <p className="mb-2 text-sm font-medium">Родени след 1959 г., %</p>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <F name="s_e_doo" label="ДОО, лице" v={p(r.std.employee.doo)} />
                    <F name="s_e_dzpo" label="ДЗПО, лице" v={p(r.std.employee.dzpo)} />
                    <F name="s_e_zo" label="ЗО, лице" v={p(r.std.employee.zo)} />
                    <F name="s_r_doo" label="ДОО, работодател (без ТЗПБ)" v={p(r.std.employer.doo)} />
                    <F name="s_r_dzpo" label="ДЗПО, работодател" v={p(r.std.employer.dzpo)} />
                    <F name="s_r_zo" label="ЗО, работодател" v={p(r.std.employer.zo)} />
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-sm font-medium">Родени преди 1960 г. (без ДЗПО), %</p>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <F name="o_e_doo" label="ДОО, лице" v={p(r.old.employee.doo)} />
                    <F name="o_e_zo" label="ЗО, лице" v={p(r.old.employee.zo)} />
                    <F name="o_r_doo" label="ДОО, работодател" v={p(r.old.employer.doo)} />
                    <F name="o_r_zo" label="ЗО, работодател" v={p(r.old.employer.zo)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <F name="u_e" label="Безработица, лице, %" v={p(r.unemployment.employee)} />
                  <F name="u_r" label="Безработица, работодател, %" v={p(r.unemployment.employer)} />
                  <F name="max" label="Максимален осиг. доход, €" v={e(r.maxInsurable)} />
                  <F name="min" label="Минимална заплата, €" v={e(r.minWage)} />
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Минимален осигурителен доход (МОД) за дейността на фирмата, €</p>
                  <p className="mb-2 text-xs text-slate-500">По Закона за бюджета на ДОО, за основната икономическа дейност (КИД) на фирмата, по квалификационни групи по НКПД (първата цифра на кода на длъжността). Празно = минималната заплата. Осигуровките се правят поне върху МОД за отработените дни.</p>
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-9">
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((g) => <F key={g} name={`mod_${g}`} label={`Група ${g}`} v={r.mod?.[g] ? e(r.mod[g]) : ""} />)}
                  </div>
                </div>
                <label className="block text-xs font-medium text-slate-600">Бележка<input name="note" defaultValue={r.note ?? ""} disabled={!can} className={input + " mt-1 h-10"} /></label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="verified" defaultChecked={r.verified} disabled={!can} className="h-5 w-5" />Проверени от счетоводител</label>
                {can && <div className="flex flex-wrap gap-2"><button className="h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">Запази {r.year} г.</button></div>}
              </form>
              {can && custom && <form action={resetYearRates} className="mt-2"><input type="hidden" name="year" value={r.year} /><button className="text-sm font-medium text-slate-500 underline">Върни вградените стойности</button></form>}
              <p className="mt-3 text-xs text-slate-500">Общо за работодателя (след 1959 г.): {p(r.std.employer.doo + r.std.employer.dzpo + r.std.employer.zo + tzpb)}% с ТЗПБ · за лицето: {p(r.std.employee.doo + r.std.employee.dzpo + r.std.employee.zo)}% · таван {money(r.maxInsurable)}</p>
            </Card>
          ))}
        </div>
        <Explain title="Защо по години">
          Всеки месец се смята със ставките на своята година. Когато дойде нова година, добавете я тук (<Link href={`/payroll/rates?y=${new Date().getFullYear() + 1}`} className="underline">{new Date().getFullYear() + 1} г.</Link>) с числата от Закона за бюджета на ДОО. Одобрените месеци не се променят: те са запазени, както са подадени.
        </Explain>
      </div>
    </>
  );
}
