import { vatMonth } from "@/lib/vat";
import { NOW, getCompany } from "@/lib/queries";

export const dynamic = "force-dynamic";

const n = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const d = (iso: string) => iso.split("-").reverse().join(".");
const q = (s: string) => `"${String(s).replace(/"/g, '""')}"`;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const [y, m] = (u.searchParams.get("p") ?? "").split("-").map(Number);
  if (!y || !m) return new Response("Невалиден период", { status: 400 });
  const v = await vatMonth(y, m, NOW.date);
  const f = u.searchParams.get("f") ?? "sales";
  let rows: (string | number)[][] = [];
  if (f === "sales") {
    rows = [["№", "Вид документ", "Номер", "Дата", "ИН на контрагента", "Контрагент", "Вид стока/услуга", "к.10 Общо ДО", "к.20 Общо ДДС", "к.11 ДО 20%", "к.21 ДДС 20%", "к.12 ДО ВОП/чл.82", "к.22 ДДС ВОП/чл.82", "к.13 ДО 9%", "к.24 ДДС 9%", "к.14 Износ 0%", "к.15 ВОД", "к.16 Други 0%", "к.19 Освободени"],
      ...v.sales.map((r) => [r.seq, r.docType, r.number, d(r.date), r.partyId, r.partyName, r.description, n(r.c10), n(r.c20), n(r.c11), n(r.c21), n(r.c12), n(r.c22), n(r.c13), n(r.c24), n(r.c14), n(r.c15), n(r.c16), n(r.c19)])];
  } else if (f === "purchases") {
    rows = [["№", "Вид документ", "Номер", "Дата", "ИН на контрагента", "Контрагент", "Вид стока/услуга", "к.30 ДО без право на ДК", "к.31 ДО с пълно право на ДК", "к.41 ДДС с пълно право на ДК", "к.32 ДО с частично право на ДК", "к.42 ДДС с частично право на ДК"],
      ...v.purchases.map((r) => [r.seq, r.docType, r.number, d(r.date), r.partyId, r.partyName, r.description, n(r.c30), n(r.c31), n(r.c41), n(r.c32), n(r.c42)])];
  } else if (f === "vies") {
    rows = [["ДДС номер на получателя", "Име", "Стойност на ВОД"], ...v.vies.map((r) => [r.vin, r.name, n(r.base)])];
  } else {
    rows = [["Клетка", "Стойност"], ...Object.entries(v.decl).sort().map(([k, val]) => [k, n(val)])];
  }
  const company = await getCompany();
  const head = [[`${company.name}`, `Период ${String(m).padStart(2, "0")}.${y}`, "Суми в евро"]];
  const csv = "﻿" + [...head, [], ...rows].map((r) => r.map((c) => q(String(c))).join(";")).join("\r\n");
  const names: Record<string, string> = { sales: "dnevnik-prodajbi", purchases: "dnevnik-pokupki", vies: "vies", decl: "spravka-deklaracia" };
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${names[f] ?? f}-${y}-${String(m).padStart(2, "0")}.csv"` } });
}
