import { Card } from "@/components/ui";
import { input } from "@/lib/styles";
import { saveCivil } from "@/lib/civil-actions";
import DateInput from "@/components/DateInput";

type C = { id?: number; name?: string; egn?: string; description?: string; date?: string; amount?: number; insured?: boolean; iban?: string | null };

export default function CivilForm({ c, today }: { c?: C; today: string }) {
  return (
    <Card className="p-5 md:p-6">
      <form action={saveCivil} className="space-y-4">
        {c?.id && <input type="hidden" name="id" value={c.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="mb-1.5 block text-sm font-medium">Изпълнител (име и фамилия)</label><input name="name" required defaultValue={c?.name} className={input} /></div>
          <div><label className="mb-1.5 block text-sm font-medium">ЕГН</label><input name="egn" required inputMode="numeric" maxLength={10} defaultValue={c?.egn} className={input} /></div>
        </div>
        <div><label className="mb-1.5 block text-sm font-medium">Каква работа е свършена</label><input name="description" required defaultValue={c?.description} placeholder="напр. Ремонт на покрива на склада" className={input} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="mb-1.5 block text-sm font-medium">Възнаграждение (бруто), EUR</label><input name="amount" required inputMode="decimal" defaultValue={c?.amount ? (c.amount / 100).toFixed(2) : ""} className={input} /></div>
          <div><label className="mb-1.5 block text-sm font-medium">Дата на приемане на работата</label><DateInput name="date" required defaultValue={c?.date ?? today} className={input} /></div>
        </div>
        <div><label className="mb-1.5 block text-sm font-medium">IBAN на изпълнителя</label><input name="iban" defaultValue={c?.iban ?? ""} className={input} /></div>
        <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm">
          <input type="checkbox" name="insured" defaultChecked={c?.insured ?? true} className="mt-0.5 h-5 w-5" />
          <span>Дължат се осигуровки<span className="block text-xs text-slate-500">Махнете отметката, ако лицето е пенсионер или вече е осигурено на максималния доход. Ако не сте сигурни, попитайте счетоводителя.</span></span>
        </label>
        <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запиши</button>
      </form>
    </Card>
  );
}
