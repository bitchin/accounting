import type { CompanySettings } from "@/lib/queries";
import { input } from "@/lib/styles";

/** Полетата за данните на фирмата (настройки и нова фирма). */
export default function CompanyFields({ c, full }: { c?: Partial<CompanySettings>; full?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
      <F label="Име на фирмата" hint="Както е в Търговския регистър, напр. „Слънце ООД“" wide><input name="name" required defaultValue={c?.name} className={input} /></F>
      <F label="ЕИК" hint="9 цифри (13 за клон)"><input name="eik" required inputMode="numeric" defaultValue={c?.eik} className={input} /></F>
      <F label="Регистрирана по ДДС?" hint="Ако да, начислявате 20% ДДС и подавате декларация всеки месец">
        <label className="flex h-12 items-center gap-3 rounded-xl bg-white px-3.5 ring-1 ring-slate-200"><input type="checkbox" name="vat_registered" defaultChecked={c?.vat_registered} className="h-5 w-5 accent-emerald-600" />Да, имаме ДДС номер</label>
      </F>
      <F label="ДДС номер" hint="Ако е празно, ще е BG + ЕИК"><input name="vat_no" defaultValue={c?.vat_no} className={input} placeholder="BG…" /></F>
      <F label="Седалище и адрес" wide><input name="address" defaultValue={c?.address} className={input} placeholder="гр. …, ул. …" /></F>
      <F label="Управител" hint="Подписва договорите и декларациите"><input name="manager" defaultValue={c?.manager} className={input} /></F>
      <F label="Как да ви наричаме" hint="За поздрава на началната страница"><input name="owner" defaultValue={c?.owner} className={input} /></F>
      {full && <>
        <F label="IBAN на фирмата" hint="Печата се във фактурите"><input name="iban" defaultValue={c?.iban} className={input} placeholder="BG80… или IBAN от друга държава" /></F>
        <F label="Банка"><input name="bank" defaultValue={c?.bank} className={input} /></F>
        <F label="Имейл"><input name="email" type="email" defaultValue={c?.email} className={input} /></F>
        <F label="Телефон"><input name="phone" defaultValue={c?.phone} className={input} /></F>
        <F label="Счетоводител" hint="Име или фирма, по желание" wide><input name="accountant" defaultValue={c?.accountant} className={input} /></F>
      </>}
    </div>
  );
}
function F({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={wide ? "sm:col-span-2" : ""}><label className="mb-1.5 block text-sm font-medium">{label}</label>{children}{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>;
}
