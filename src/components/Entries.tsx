import { Card } from "./ui";
import { money } from "@/lib/format";
import { isAccountantMode } from "@/lib/access";

/** „Как е осчетоводено“: записите Дт/Кт за документ. */
export default async function Entries({ entries }: { entries: { account: string; name: string; debit: number; credit: number }[] }) {
  // показва се само в режим „за счетоводител“ (превключва се от „Още“)
  if (!entries.length || !(await isAccountantMode())) return null;
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Как е осчетоводено</h2>
      <p className="mb-3 text-sm text-slate-500">Записите се правят автоматично. За счетоводителя.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1.5 font-medium">Сметка</th><th className="py-1.5 text-right font-medium">Дебит</th><th className="py-1.5 text-right font-medium">Кредит</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map((e, k) => (
              <tr key={k}><td className="py-2"><span className="font-mono text-xs text-slate-500">{e.account}</span> {e.name}</td><td className="py-2 text-right tabular-nums">{e.debit ? money(e.debit) : ""}</td><td className="py-2 text-right tabular-nums">{e.credit ? money(e.credit) : ""}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
