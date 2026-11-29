import { getCompany, getInvoice, listParties } from "@/lib/queries";
import type { Prefill } from "./InvoiceForm";
import { addDaysIso, todayIso } from "@/lib/format";
import { nextInvoiceNumber } from "@/lib/invoice-queries";
import Notice from "@/components/Notice";
import { fxFormProps } from "@/lib/fx-form";
import { stockFormProps } from "@/lib/stock-form";
import InvoiceForm from "./InvoiceForm";
import CostCenterSelect from "@/components/CostCenterSelect";

export const dynamic = "force-dynamic";

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ kind?: string; err?: string; advance?: string; doc?: string }> }) {
  const sp = await searchParams;
  let kind: "out" | "in" = sp.kind === "in" ? "in" : "out";
  const [parties, c, next, fxp, stk] = await Promise.all([listParties(), getCompany(), nextInvoiceNumber(), fxFormProps(), stockFormProps()]);
  // Окончателна фактура след авансова: същият контрагент и ред за приспадане на аванса (с минус).
  let prefill: Prefill | undefined;
  const adv = sp.advance ? await getInvoice(Number(sp.advance)) : null;
  if (adv && !adv.annulled) {
    kind = adv.kind;
    const advLines = adv.lines.filter((l) => l.category === "advance" && l.net > 0);
    const today = todayIso();
    prefill = {
      partyId: String(adv.party_id), partyName: adv.party, eik: adv.eik ?? "", foreign: adv.country !== "BG", number: "", description: "", category: "", price: "", rate: "20",
      date: today, due: addDaysIso(today, 14), currency: adv.currency, fxRate: adv.currency !== "EUR" ? String(adv.fx_rate).replace(".", ",") : undefined,
      lines: [
        { description: "", unit: "бр.", qty: "1", price: "", rate: "20", category: "" },
        ...advLines.map((l) => ({ description: `Приспадане на аванс по фактура № ${adv.number} от ${adv.date.split("-").reverse().join(".")}`, unit: l.unit, qty: "1",
          price: (-(l.cur_price ?? l.price) * l.qty / 100).toFixed(2).replace(".", ","), rate: String(l.vat_rate), reason: l.vat_reason, category: "advance" })),
      ],
    };
  }
  if (!prefill && sp.doc) {
    const pg = await (await import("@/lib/db")).db();
    const { listSalesDocs, docLines } = await import("@/lib/sales-docs");
    const sd = (await listSalesDocs(pg, undefined, Number(sp.doc)))[0];
    if (sd && !sd.invoice_id && sd.kind !== "receipt") {
      kind = "out";
      const p = parties.find((x) => x.id === sd.party_id);
      const today = todayIso();
      prefill = {
        partyId: String(sd.party_id), partyName: sd.party, eik: "", foreign: (p?.country ?? "BG") !== "BG", number: "", description: "", category: "", price: "", rate: "20", date: today, due: addDaysIso(today, p?.pay_days ?? 14), fromDoc: sd.id,
        lines: (await docLines(pg, sd.id)).map((l) => ({ description: l.description, unit: l.unit, qty: String(l.qty).replace(".", ","), price: (l.price / 100).toFixed(2).replace(".", ","), rate: String(l.vat_rate), reason: l.vat_rate === 0 ? ((p?.country ?? "BG") !== "BG" ? "vod" : "other0") : null, category: "", item_id: l.item_id ? String(l.item_id) : "", discount: l.discount_pct ? String(l.discount_pct).replace(".", ",") : "" })),
      };
    }
  }
  return <InvoiceForm kind={kind} parties={parties} prefill={prefill} {...fxp} {...stk} vatRegistered={c.vat_registered} nextNumber={next} banner={<Notice err={sp.err} />} extra={<CostCenterSelect />} />;
}
