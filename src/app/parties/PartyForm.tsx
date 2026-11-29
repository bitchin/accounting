import EikLookup from "./EikLookup";
import { input } from "@/lib/styles";
import { saveParty } from "@/lib/edit-actions";
import { EXPENSE_CATS, INCOME_CATS } from "@/lib/accounts";
import type { PartyFull } from "@/lib/queries";

const F = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <div><label className="mb-1.5 block text-sm font-medium">{label}</label>{children}{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>
);

export default function PartyForm({ p }: { p?: Partial<PartyFull> & { id: number; name: string; country: string } }) {
  return (
    <form action={saveParty} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <F label="Име на фирмата"><input name="name" required defaultValue={p?.name} className={input} /></F>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="ЕИК"><input name="eik" defaultValue={p?.eik ?? ""} inputMode="numeric" className={input} /></F>
        <F label="ДДС номер"><input name="vat_no" defaultValue={p?.vat_no ?? ""} placeholder="напр. BG123456789" className={input} /></F>
      </div>
      <EikLookup />
      <F label="Държава" hint="За фирма от ЕС с ДДС номер продажбите са без ДДС и влизат във VIES.">
        <select name="country" defaultValue={p?.country === "BG" || !p ? "BG" : "EU"} className={input}>
          <option value="BG">България</option><option value="EU">Друга държава в ЕС</option>
        </select>
      </F>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="МОЛ (управител)"><input name="mol" defaultValue={p?.mol ?? ""} className={input} /></F>
        <F label="Телефон"><input name="phone" defaultValue={p?.phone ?? ""} inputMode="tel" className={input} /></F>
        <F label="Имейл"><input name="email" type="email" defaultValue={p?.email ?? ""} className={input} /></F>
        <F label="Адрес"><input name="address" defaultValue={p?.address ?? ""} className={input} /></F>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="IBAN" hint="Ползва се за плащане към доставчика и се проверява."><input name="iban" defaultValue={p?.iban ?? ""} className={input + " font-mono"} placeholder="BG.." /></F>
        <F label="Банка"><input name="bank" defaultValue={p?.bank ?? ""} className={input} /></F>
        <F label="Срок на плащане, дни" hint="Попълва се сам в „Да се плати до“ при нова фактура. Празно = 14 дни."><input name="pay_days" defaultValue={p?.pay_days ?? ""} inputMode="numeric" className={input} /></F>
        <F label="Категория по подразбиране" hint="Предлага се на редовете на нова фактура с тази фирма.">
          <select name="default_category" defaultValue={p?.default_category ?? ""} className={input}>
            <option value="">Без</option>
            <optgroup label="Когато купувам">{EXPENSE_CATS.filter((c) => c.key !== "advance").map((c) => <option key={"e" + c.key} value={c.key}>{c.label}</option>)}</optgroup>
            <optgroup label="Когато продавам">{INCOME_CATS.filter((c) => c.key !== "advance").map((c) => <option key={"i" + c.key} value={c.key}>{c.label}</option>)}</optgroup>
          </select>
        </F>
      </div>
      <F label="Отстъпка на клиента, %" hint="Предлага се автоматично на редовете с артикул от склада в нова фактура към тази фирма (търговска отстъпка).">
        <input name="discount_pct" defaultValue={p?.discount_pct ? String(p.discount_pct).replace(".", ",") : ""} inputMode="decimal" className={input} />
      </F>
      <F label="Бележка"><input name="note" defaultValue={p?.note ?? ""} className={input} /></F>
      <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази</button>
    </form>
  );
}
