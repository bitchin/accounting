/** Връзка към документа, от който е създаден записът. */
export function sourceHref(docType: string, docId: number | null, entryId: number): string {
  const ym = docId ? `${Math.floor(docId / 100)}-${String(docId % 100).padStart(2, "0")}` : "";
  switch (docType) {
    case "invoice": return `/invoices/${docId}`;
    case "payment": return `/bank/${docId}`;
    case "payroll": return `/payroll?p=${ym}`;
    case "vat_close": return `/vat?p=${ym}`;
    case "depr": return "/assets";
    case "asset": case "asset_out": return `/assets/${docId}`;
    case "opening": return "/ledger/opening";
    case "trip": return `/payroll/trips/${docId}`;
    case "vat_protocol": return `/vat/protocols/${docId}`;
    case "fiscal": return `/vat/fiscal/${docId}`;
    default: return `/ledger/entry/${entryId}`;
  }
}

/** Период от параметрите на адреса; по подразбиране текущата година. */
export function period(sp: { from?: string; to?: string }, today: string) {
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const from = ok(sp.from) ? sp.from! : `${today.slice(0, 4)}-01-01`;
  const to = ok(sp.to) ? sp.to! : `${today.slice(0, 4)}-12-31`;
  return { from, to };
}
