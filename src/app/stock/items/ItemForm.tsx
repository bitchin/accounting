import { ITEM_TYPES } from "@/lib/stock-core";
import { saveItem } from "@/lib/stock-actions";
import { input } from "@/lib/styles";
import type { StockItem } from "@/lib/stock";

export default function ItemForm({ item }: { item?: StockItem | null }) {
  const locked = !!item && item.moves > 0;
  return (
    <form action={saveItem} className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
      {item && <input type="hidden" name="id" value={item.id} />}
      <label className="block text-sm sm:col-span-2">Наименование<input name="name" required defaultValue={item?.name} placeholder="напр. Ябълков сок 1 л" className={input + " mt-1"} /></label>
      <label className="block text-sm">Код<input name="code" defaultValue={item?.code} placeholder="автоматично, ако е празно" className={input + " mt-1"} /></label>
      <label className="block text-sm">Мярка<input name="unit" defaultValue={item?.unit ?? "бр."} list="units" className={input + " mt-1"} /><datalist id="units">{["бр.", "кг", "л", "м", "кутия", "стек"].map((u) => <option key={u} value={u} />)}</datalist></label>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm">Вид</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {Object.entries(ITEM_TYPES).map(([k, t]) => (
            <label key={k} className="flex items-start gap-2 rounded-xl p-3 text-sm ring-1 ring-slate-200 has-[:checked]:bg-emerald-50 has-[:checked]:ring-emerald-500">
              <input type="radio" name="type" value={k} defaultChecked={(item?.type ?? "goods") === k} disabled={locked && item?.type !== k} className="mt-1" />
              <span><b>{t.label}</b><span className="block text-xs text-slate-500">{k === "goods" ? "купувате и препродавате (сметка 304)" : k === "material" ? "влагате в производство или ползвате (302)" : "произвеждате сами (303)"}</span></span>
            </label>
          ))}
        </div>
        {locked && <p className="mt-1 text-xs text-slate-500">Видът не може да се смени, защото артикулът вече има движения.</p>}
      </fieldset>
      <label className="block text-sm">Продажна цена без ДДС (€)<input name="price" inputMode="decimal" defaultValue={item ? (item.price / 100).toFixed(2) : ""} className={input + " mt-1"} /></label>
      <label className="block text-sm">ДДС<select name="vat_rate" defaultValue={item?.vat_rate ?? 20} className={input + " mt-1"}><option value={20}>20%</option><option value={9}>9%</option><option value={0}>0%</option></select></label>
      <label className="block text-sm sm:col-span-2">Баркод (по желание)<input name="barcode" defaultValue={item?.barcode ?? ""} inputMode="numeric" placeholder="сканирайте или въведете; ползва се при фактуриране" className={input + " mt-1"} /></label>
      <label className="block text-sm sm:col-span-2">Минимално количество<input name="min_qty" inputMode="decimal" defaultValue={item?.min_qty || ""} placeholder="ще ви предупредим, когато наличността падне под него" className={input + " mt-1"} /></label>
      <button className="h-12 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 sm:col-span-2">Запиши</button>
    </form>
  );
}
