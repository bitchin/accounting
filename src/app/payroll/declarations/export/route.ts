import { declarations } from "@/lib/declarations";
import { getCompany } from "@/lib/queries";

export const dynamic = "force-dynamic";
const n = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;

export async function GET(req: Request) {
  const company = await getCompany();
  const [y, m] = (new URL(req.url).searchParams.get("p") ?? "").split("-").map(Number);
  if (!y || !m) return new Response("Невалиден период", { status: 400 });
  const d = await declarations(y, m);
  const rows: (string | number)[][] = [
    [company.name, `ЕИК ${company.eik}`, `Период ${String(m).padStart(2, "0")}.${y}`, "Суми в евро"], [],
    ["Декларация 1 — помощна справка, не е файл за подаване"], ["ЕГН", "Име", "Вид осигурен", "Дни в осигуряване", "Платен отпуск", "Болничен", "Неплатен отпуск", "Брутно", "Осигурителен доход", "Здравна основа при отпуск (предварителна)", "ДОО", "ТЗПБ", "ДЗПО", "ЗО", "Данък"],
    ...d.d1.map((r) => [r.egn, r.name, r.type, r.workdays, r.leave, r.sick, r.unpaid, n(r.gross), n(r.base), r.healthLeaveBase == null ? "" : n(r.healthLeaveBase), n(r.doo), n(r.tzpb), n(r.dzpo), n(r.zo), n(r.tax)]),
    [], ["Декларация 6"], ["Вид", "Сума"], ...d.d6.map((r) => [r.code, n(r.amount)]), ["Общо", n(d.total)],
  ];
  const csv = "﻿" + rows.map((r) => r.map(q).join(";")).join("\r\n");
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="d1-d6-${y}-${String(m).padStart(2, "0")}.csv"` } });
}
