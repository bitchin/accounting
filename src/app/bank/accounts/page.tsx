import Link from "next/link";
import { ArrowLeft, Landmark } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { listBankAccounts } from "@/lib/banking";
import { deleteBankAccount, saveBankAccount } from "@/lib/banking-actions";
import { bicFor } from "@/lib/bankfiles";
import { money } from "@/lib/format";
import { input } from "@/lib/styles";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-dynamic";

export default async function BankAccounts({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const accounts = await listBankAccounts(true);
  return (
    <>
      <Link href="/bank" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Банка</Link>
      <PageHeader title="Банкови сметки" subtitle="Всяка сметка има своя подсметка в счетоводството, своя наличност и свои извлечения" />
      <Notice err={sp.err} ok={sp.saved && "Записано."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          {accounts.map((a) => (
            <Card key={a.code} className="p-5">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-sky-700"><Landmark size={18} /></span>
                <div className="min-w-0 flex-1"><p className="font-semibold">{a.name} {!a.active && <Badge tone="slate">неактивна</Badge>}</p><p className="truncate text-xs text-slate-500">сметка {a.code} · {a.currency}{a.iban ? ` · ${a.iban}` : ""}{a.iban && bicFor(a.iban) ? ` · ${bicFor(a.iban)}` : ""}</p></div>
                <p className="font-semibold tabular-nums">{money(a.balance)}</p>
                <RowMenu label={`Действия за ${a.name}`} actions={[
                  { label: "Движения по сметката", href: `/bank?acc=${a.code}`, icon: "view", primary: true },
                  { label: "Ново плащане", href: `/bank/new?acc=${a.code}`, icon: "pay" },
                  { label: "Качи извлечение", href: "/bank/import", icon: "download" },
                  { label: "Главна книга", href: `/ledger/account/${a.code}`, icon: "doc" },
                  ...(a.code !== "503" ? [{ label: "Изтрий", action: deleteBankAccount, fields: { code: a.code }, danger: true, confirm: "Сметката се изтрива само ако няма движения." } as RowAction] : []),
                ]} />
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-medium text-slate-600">Редактирай</summary>
                <form action={saveBankAccount} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input type="hidden" name="code" value={a.code} />
                  <label className="text-sm">Име<input name="name" defaultValue={a.name} required className={input + " mt-1"} /></label>
                  <label className="text-sm">IBAN<input name="iban" defaultValue={a.iban} className={input + " mt-1"} /></label>
                  {a.code !== "503" && <label className="text-sm">Състояние<select name="active" defaultValue={a.active ? "1" : "0"} className={input + " mt-1"}><option value="1">Активна</option><option value="0">Неактивна (скрита)</option></select></label>}
                  <div className="flex items-end gap-2"><button className="h-12 flex-1 rounded-xl bg-slate-900 text-sm font-semibold text-white">Запази</button>{a.code !== "503" && <ConfirmDelete action={deleteBankAccount} fields={{ code: a.code }} label="Изтрий" warning="Само ако няма движения." />}</div>
                </form>
              </details>
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold">Нова сметка</h2>
            <form action={saveBankAccount} className="mt-3 space-y-3">
              <label className="block text-sm">Име<input name="name" required placeholder="напр. Сметка в ДСК" className={input + " mt-1"} /></label>
              <label className="block text-sm">IBAN<input name="iban" placeholder="BG.." className={input + " mt-1"} /></label>
              <label className="block text-sm">Валута<select name="currency" className={input + " mt-1"}>{["EUR", "USD", "GBP", "CHF", "RON", "TRY"].map((c) => <option key={c}>{c}</option>)}</select></label>
              <button className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">Добави сметката</button>
            </form>
          </Card>
          <Explain title="Как работят няколко сметки">
            Сметките в евро стават подсметки на 503 (5031, 5032…), а валутните на 504. Плащанията и извлеченията се записват към избраната сметка. Превод между две ваши сметки се прави от „<Go href="/bank/new">Ново плащане</Go>“ → „Друго“ → „Превод към…“.
          </Explain>
        </div>
      </div>
    </>
  );
}
