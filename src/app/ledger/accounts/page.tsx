import Link from "next/link";
import { ArrowLeft, EyeOff, Plus } from "lucide-react";
import { Badge, Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { db } from "@/lib/db";
import { chartRows } from "@/lib/chart";
import { accountHelp } from "@/lib/account-help";
import { addSubAccount, deleteAccount, renameAccount, toggleAccount } from "@/lib/chart-actions";
import { input } from "@/lib/styles";

export const dynamic = "force-dynamic";

export default async function Accounts({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; renamed?: string; toggled?: string; deleted?: string; parent?: string }> }) {
  const sp = await searchParams;
  const rows = await chartRows(await db());
  const parents = rows.filter((r) => !r.custom && !/^50[34]/.test(r.code));
  const custom = rows.filter((r) => r.custom);
  const nameOf = new Map(rows.map((r) => [r.code, r.name]));
  return (
    <>
      <Link href="/ledger?tab=chart" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Сметкоплан</Link>
      <PageHeader title="Подсметки (аналитични сметки)" subtitle="Разделете една сметка на по-подробни, напр. 602 на „6021 Наем офис“ и „6022 Счетоводни услуги“" />
      <Notice err={sp.err} ok={(sp.saved && `Подсметка ${sp.saved} е добавена.`) || (sp.renamed && "Името е сменено.") || (sp.toggled && "Готово.") || (sp.deleted && "Подсметката е изтрита.")} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="divide-y divide-slate-100">
          {custom.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма собствени подсметки. Добавете първата от формата.</p>}
          {custom.map((r) => (
            <div key={r.code} id={`a${r.code}`} className={cx("p-4 md:px-5", !r.active && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/ledger/account/${encodeURIComponent(r.code)}`} className="w-20 shrink-0 font-mono font-semibold text-emerald-700 hover:underline">{r.code}</Link>
                <form action={renameAccount} className="flex min-w-0 flex-1 gap-2">
                  <input type="hidden" name="code" value={r.code} />
                  <input name="name" defaultValue={r.name} aria-label={`Име на ${r.code}`} className={input + " h-10 min-w-0 flex-1"} />
                  <button className="h-10 shrink-0 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
                </form>
                <form action={toggleAccount}><input type="hidden" name="code" value={r.code} />
                  <button className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"><EyeOff size={14} />{r.active ? "Скрий" : "Покажи"}</button></form>
                {!r.used && <ConfirmDelete small action={deleteAccount} fields={{ code: r.code }} label="Изтрий подсметката" warning="Изтриване?" />}
              </div>
              <p className="mt-1 text-xs text-slate-500">Към {r.parent} {r.parent ? nameOf.get(r.parent) : ""}{r.used ? " · има записи, не може да се изтрие" : ""}{!r.active && <> · <Badge>скрита</Badge></>}</p>
              {r.parent && accountHelp(r.code) && <p className="mt-1 text-xs text-slate-500">{accountHelp(r.code)!.w}</p>}
            </div>
          ))}
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Plus size={18} />Нова подсметка</h2>
            <form action={addSubAccount} className="mt-3 space-y-3">
              <label className="block text-sm">Основна сметка
                <select name="parent" defaultValue={sp.parent ?? "602"} className={input + " mt-1"}>{parents.map((p) => <option key={p.code} value={p.code}>{p.code} {p.name}</option>)}</select></label>
              <label className="block text-sm">Код на подсметката<input name="code" required placeholder="напр. 6021 или 411/1" className={input + " mt-1 font-mono"} /></label>
              <label className="block text-sm">Име<input name="name" required placeholder="напр. Наем офис" className={input + " mt-1"} /></label>
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Добави</button>
            </form>
          </Card>
          <Explain title="Как се ползват">
            Подсметката наследява вида на основната (актив, пасив, разход, приход), излиза в оборотната ведомост, главната книга и във всички избори на сметка при ръчно контиране. Документите (фактури, заплати) продължават да се осчетоводяват по основните сметки, а подсметките ползвате в ръчните записи и шаблоните. Сметка със записи не се изтрива. Скрива се, когато салдото ѝ е нула.
          </Explain>
        </div>
      </div>
    </>
  );
}
