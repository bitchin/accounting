import { input } from "@/lib/styles";
import { saveParty } from "@/lib/edit-actions";

export default function PartyForm({ p }: { p?: { id: number; name: string; eik: string | null; vat_no: string | null; country: string } }) {
  return (
    <form action={saveParty} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div><label className="mb-1.5 block text-sm font-medium">Име на фирмата</label><input name="name" required defaultValue={p?.name} className={input} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="mb-1.5 block text-sm font-medium">ЕИК</label><input name="eik" defaultValue={p?.eik ?? ""} inputMode="numeric" className={input} /></div>
        <div><label className="mb-1.5 block text-sm font-medium">ДДС номер</label><input name="vat_no" defaultValue={p?.vat_no ?? ""} placeholder="напр. BG123456789" className={input} /></div>
      </div>
      <div><label className="mb-1.5 block text-sm font-medium">Държава</label>
        <select name="country" defaultValue={p?.country === "BG" || !p ? "BG" : "EU"} className={input}>
          <option value="BG">България</option><option value="EU">Друга държава в ЕС</option>
        </select>
        <p className="mt-1.5 text-xs text-slate-500">За фирма от ЕС с ДДС номер продажбите са без ДДС и влизат във VIES.</p>
      </div>
      <button className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700">Запази</button>
    </form>
  );
}
