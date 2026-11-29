import DateInput from "@/components/DateInput";
import { saveVatProtocol } from "@/lib/vat-protocol-actions";
import { PROTOCOL_ACCOUNTS, PROTOCOL_KIND, type ProtocolKind } from "@/lib/vat-protocols";
import { input } from "@/lib/styles";

export type ProtocolValues = { id?: number; kind: ProtocolKind; date: string; description: string; base: number; vat_rate: number; account: string; note: string | null };

export default function ProtocolForm({ v, today }: { v?: ProtocolValues; today: string }) {
  return (
    <form action={saveVatProtocol} className="grid grid-cols-2 gap-3">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <label className="col-span-2 text-sm">Вид
        <select name="kind" defaultValue={v?.kind ?? "personal"} className={input + " mt-1"}>
          {(Object.keys(PROTOCOL_KIND) as ProtocolKind[]).map((k) => <option key={k} value={k}>{PROTOCOL_KIND[k].label}</option>)}
        </select>
      </label>
      <label className="text-sm">Дата<DateInput name="date" required defaultValue={v?.date ?? today} className={input + " mt-1"} /></label>
      <label className="text-sm">Ставка
        <select name="vat_rate" defaultValue={String(v?.vat_rate ?? 20)} className={input + " mt-1"}><option value="20">20%</option><option value="9">9%</option></select>
      </label>
      <label className="col-span-2 text-sm">Какво<input name="description" required defaultValue={v?.description} placeholder="напр. Бракувани стоки по протокол за брак № 3" className={input + " mt-1"} /></label>
      <label className="text-sm">Данъчна основа, €<input name="base" required inputMode="decimal" defaultValue={v ? (v.base / 100).toFixed(2).replace(".", ",") : ""} className={input + " mt-1"} /></label>
      <label className="text-sm">За сметка на
        <select name="account" defaultValue={v?.account ?? "609"} className={input + " mt-1"}>{PROTOCOL_ACCOUNTS.map(([a, l]) => <option key={a} value={a}>{l}</option>)}</select>
      </label>
      <label className="col-span-2 text-sm">Бележка (по желание)<input name="note" defaultValue={v?.note ?? ""} className={input + " mt-1"} /></label>
      <button className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700">{v?.id ? "Запиши промените" : "Състави протокола"}</button>
    </form>
  );
}
