"use client";
import { useActionState, useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { createKeyAction, type NewKeyState } from "@/lib/api-key-actions";

const input = "h-12 w-full rounded-xl border-0 bg-white px-3.5 text-base ring-1 ring-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500";

/** Създаване на ключ: пълният ключ се показва веднъж, с бутон за копиране. */
export default function NewKey({ disabled }: { disabled?: boolean }) {
  const [state, action, pending] = useActionState<NewKeyState, FormData>(createKeyAction, undefined);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
        <label className="block text-sm font-medium">Име (за какво е)
          <input name="name" required maxLength={60} placeholder="Онлайн магазин" className={input + " mt-1.5"} disabled={disabled} />
        </label>
        <label className="block text-sm font-medium">Права
          <select name="scope" defaultValue="write" className={input + " mt-1.5"} disabled={disabled}>
            <option value="write">Създава и чете</option>
            <option value="read">Само чете</option>
          </select>
        </label>
        <button disabled={pending || disabled} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><KeyRound size={18} />Нов ключ</button>
      </form>
      {state?.err && <p className="mt-3 text-sm text-rose-700">{state.err}</p>}
      {state?.key && (
        <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">
          <p className="font-semibold">Ключът „{state.name}“ е създаден. Копирайте го сега: няма да се покаже отново.</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs ring-1 ring-amber-200">{state.key}</code>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(state.key!).then(() => setCopied(true)).catch(() => {}); }} className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold ring-1 ring-amber-200 hover:bg-amber-100"><Copy size={16} />{copied ? "Копиран" : "Копирай"}</button>
          </div>
          <p className="mt-2">Дайте го на програмиста на външната система. Пазете го като парола: с него може да се създават фактури от името на фирмата.</p>
        </div>
      )}
    </div>
  );
}
