"use client";
import { useState } from "react";
import { Search } from "lucide-react";

/** Попълва име, адрес и ДДС номер по ЕИК или ДДС номер през VIES (само за регистрираните по ДДС). */
export default function EikLookup() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(e: React.MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form!;
    const f = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
    const eik = f("eik").value.replace(/\D/g, "");
    let vat = f("vat_no").value.trim();
    if (!vat && eik) vat = "BG" + eik;
    if (!vat) { setMsg({ ok: false, text: "Въведете ЕИК или ДДС номер." }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await (await fetch(`/api/vies?vat=${encodeURIComponent(vat)}`)).json();
      if (r.status === "valid") {
        if (r.name && !f("name").value.trim()) f("name").value = r.name;
        if (r.address && !f("address").value.trim()) f("address").value = String(r.address).replace(/\s*\n\s*/g, ", ");
        if (!f("vat_no").value.trim()) f("vat_no").value = vat.toUpperCase().replace(/[\s.-]/g, "");
        setMsg({ ok: true, text: `Намерена: ${r.name ?? ""}. Празните полета са попълнени – проверете ги. МОЛ не се предоставя.` });
      } else if (r.status === "invalid") setMsg({ ok: false, text: "Фирмата не е регистрирана по ДДС, затова няма данни във VIES. Попълнете ги ръчно." });
      else setMsg({ ok: false, text: r.message || "Справката не успя – опитайте по-късно или попълнете ръчно." });
    } catch { setMsg({ ok: false, text: "Няма връзка с VIES. Попълнете данните ръчно." }); }
    setBusy(false);
  }
  return (
    <div>
      <button type="button" onClick={run} disabled={busy} className="inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-60"><Search size={16} />{busy ? "Търся…" : "Попълни по ЕИК / ДДС №"}</button>
      {msg && <p className={"mt-2 text-sm " + (msg.ok ? "text-emerald-700" : "text-amber-800")}>{msg.text}</p>}
    </div>
  );
}
