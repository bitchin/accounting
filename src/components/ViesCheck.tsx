"use client";
import { useState } from "react";
import { CheckCircle2, Loader2, ShieldQuestion, XCircle } from "lucide-react";

type R = { vat?: string; status: "valid" | "invalid" | "unavailable" | "format"; name?: string | null; address?: string | null; message: string; checked_at?: string; cached?: boolean };
const dmy = (s?: string) => (s ? s.slice(0, 10).split("-").reverse().join(".") : "");

/** Бутон „Провери във VIES“ с резултат на място. Подайте vat или partyId. */
export default function ViesCheck({ vat, partyId, initial }: { vat?: string; partyId?: number | string; initial?: R | null }) {
  const [r, setR] = useState<R | null>(initial ?? null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const q = partyId ? `party=${partyId}` : `vat=${encodeURIComponent(vat ?? "")}`;
      const res = await fetch(`/api/vies?${q}&fresh=1`, { cache: "no-store" });
      setR(await res.json());
    } catch { setR({ status: "unavailable", message: "Няма връзка със сървъра." }); }
    setBusy(false);
  }
  const tone = r?.status === "valid" ? "bg-emerald-50 text-emerald-900 ring-emerald-100" : r?.status === "invalid" || r?.status === "format" ? "bg-rose-50 text-rose-900 ring-rose-100" : "bg-amber-50 text-amber-900 ring-amber-100";
  const Icon = r?.status === "valid" ? CheckCircle2 : r?.status === "invalid" || r?.status === "format" ? XCircle : ShieldQuestion;
  return (
    <div className="space-y-2">
      <button type="button" onClick={go} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-60">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldQuestion size={16} />}Провери във VIES
      </button>
      {r && (
        <div className={`flex items-start gap-2 rounded-xl p-3 text-sm ring-1 ${tone}`}>
          <Icon size={18} className="mt-px shrink-0" />
          <div className="min-w-0">
            <p>{r.message}</p>
            {r.name && <p className="mt-1 font-medium">{r.name}</p>}
            {r.address && <p className="text-xs">{r.address}</p>}
            {r.checked_at && r.status !== "unavailable" && <p className="mt-1 text-xs opacity-75">Проверен във VIES на {dmy(r.checked_at)}{r.vat ? ` · ${r.vat}` : ""}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
