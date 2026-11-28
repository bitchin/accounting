import { NextResponse } from "next/server";
import { buildXlsx, type Sheet } from "@/lib/xlsx";
import { listEmployees, listInvoices, listPayments, payrollMonth, NOW } from "@/lib/queries";
import { chronological, docLabel, trialBalancePeriod } from "@/lib/ledger";
import { vatMonth } from "@/lib/vat";
import { listItems } from "@/lib/stock";
import { ART73_KINDS, art73, budgetReport, cashFlow, EQ_COLS, equityStatement, nsiData } from "@/lib/fin-reports";
import { profitByCostCenter } from "@/lib/costcenters";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const STATUS = { paid: "платена", open: "неплатена", overdue: "просрочена" } as const;
const DOC = { invoice: "Фактура", credit: "Кредитно известие", debit: "Дебитно известие" } as const;
const MONTHS = ["Яну", "Фев", "Мар", "Апр", "Май", "Юни", "Юли", "Авг", "Сеп", "Окт", "Ное", "Дек"];

async function build(r: string, q: URLSearchParams): Promise<{ name: string; sheets: Sheet[] } | null> {
  const from = q.get("from") || `${NOW.year}-01-01`, to = q.get("to") || NOW.date;
  const y = Number(q.get("y")) || NOW.year, m = Number(q.get("m")) || NOW.month;
  const [py, pm] = (q.get("p") ?? "").split("-").map(Number);
  switch (r) {
    case "invoices": {
      const kind = q.get("kind") === "in" ? "in" : q.get("kind") === "out" ? "out" : undefined;
      const list = await listInvoices(kind);
      return { name: `fakturi${kind ? "-" + kind : ""}`, sheets: [{ name: "Фактури", header: ["Вид", "Документ", "Номер", "Дата", "Падеж", "Контрагент", "Описание", "Данъчна основа", "ДДС", "Общо", "Платено", "Статус"],
        money: [7, 8, 9, 10], rows: list.map((i) => [i.kind === "out" ? "Продажба" : "Покупка", DOC[i.doc_type], i.number, i.date, i.due, i.party, i.description, i.net, i.vat, i.net + i.vat, i.paid, STATUS[i.status]]) }] };
    }
    case "payments": {
      const acc = q.get("acc") || "503";
      const list = await listPayments(acc);
      return { name: `plashtania-${acc}`, sheets: [{ name: acc === "501" ? "Каса" : "Банка", header: ["Дата", "Посока", "Сума", "Контрагент", "Описание", "Фактура"], money: [2],
        rows: list.map((p) => [p.date, p.direction === "in" ? "Постъпление" : "Плащане", p.direction === "in" ? p.amount : -p.amount, p.party ?? "", p.description, p.invoice_number ?? ""]) }] };
    }
    case "trial": {
      const rows = (await trialBalancePeriod(from, to)).filter((a) => a.open || a.debit || a.credit);
      return { name: `oborotna-vedomost-${from}-${to}`, sheets: [{ name: "Оборотна ведомост", header: ["Сметка", "Име", "Нач. салдо Дт", "Нач. салдо Кт", "Оборот Дт", "Оборот Кт", "Кр. салдо Дт", "Кр. салдо Кт"], money: [2, 3, 4, 5, 6, 7],
        rows: rows.map((a) => { const end = a.open + a.debit - a.credit; return [a.code, a.name, Math.max(0, a.open), Math.max(0, -a.open), a.debit, a.credit, Math.max(0, end), Math.max(0, -end)]; }) }] };
    }
    case "journal": {
      const list = await chronological(from, to, q.get("doc") || undefined, 20000);
      return { name: `hronologichen-${from}-${to}`, sheets: [{ name: "Хронологичен регистър", header: ["№", "Дата", "Документ", "Основание", "Партньор", "Сметка", "Име на сметка", "Дебит", "Кредит"], money: [7, 8],
        rows: list.flatMap((e) => e.lines.map((l) => [e.id, e.date, e.doc_no ? `${docLabel(e.doc_type)} ${e.doc_no}` : docLabel(e.doc_type), e.description, e.party ?? "", l.account, l.name, l.debit, l.credit])) }] };
    }
    case "vat": {
      const yy = py || y, mm = pm || m;
      const v = await vatMonth(yy, mm, NOW.date);
      return { name: `dds-${yy}-${String(mm).padStart(2, "0")}`, sheets: [
        { name: "Дневник продажби", header: ["№", "Вид", "Номер", "Дата", "ИН контрагент", "Контрагент", "Описание", "к.10 Общо основа", "к.20 Общо ДДС", "к.11 Основа 20%", "к.21 ДДС 20%", "к.13 Основа 9%", "к.24 ДДС 9%", "к.12", "к.22", "к.14", "к.15", "к.16", "к.19"],
          money: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
          rows: v.sales.map((s) => [s.seq, s.docType, s.number, s.date, s.partyId, s.partyName, s.description, s.c10, s.c20, s.c11, s.c21, s.c13, s.c24, s.c12, s.c22, s.c14, s.c15, s.c16, s.c19]) },
        { name: "Дневник покупки", header: ["№", "Вид", "Номер", "Дата", "ИН контрагент", "Контрагент", "Описание", "к.30 Основа", "к.31 Основа с право на кредит", "к.41 ДДС"], money: [7, 8, 9],
          rows: v.purchases.map((p) => [p.seq, p.docType, p.number, p.date, p.partyId, p.partyName, p.description, p.c30, p.c31, p.c41]) },
        { name: "Декларация", header: ["Клетка", "Сума"], money: [1], rows: Object.entries(v.decl).map(([k, val]) => [k, val]) },
      ] };
    }
    case "payroll": {
      const yy = py || y, mm = pm || m;
      const { lines } = await payrollMonth(yy, mm);
      return { name: `zaplati-${yy}-${String(mm).padStart(2, "0")}`, sheets: [{ name: "Ведомост", header: ["Служител", "Работни дни", "Отработени", "Заплата по договор", "Класа", "Бонуси", "Бруто", "Осиг. доход", "ДОО", "ДЗПО", "ЗО", "Данък", "Нето", "Удръжки", "Аванс", "За получаване", "Осиг. работодател", "Разход общо", "Бележка"],
        money: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
        rows: lines.map((l) => [l.name, l.workdays, l.worked, l.contract, l.classAmt, l.bonus, l.gross, l.base, l.empDoo, l.empDzpo, l.empZo, l.tax, l.net, l.deductions, l.advance, l.payable, l.erTotal, l.cost, l.note]) }] };
    }
    case "employees": {
      const list = await listEmployees();
      return { name: "sluzhiteli", sheets: [{ name: "Служители", header: ["Име", "ЕГН", "Длъжност", "Начало", "Край", "Заплата", "Часове/ден", "Отпуск/год.", "Използван отпуск", "IBAN"], money: [5],
        rows: list.map((e) => [e.name, e.egn, e.role, e.start_date, e.end_date ?? "", e.gross, e.hours, e.leave_per_year, e.used, e.iban ?? ""]) }] };
    }
    case "stock": {
      const list = await listItems({ warehouseId: Number(q.get("w")) || undefined, date: q.get("date") || undefined });
      const TYPES = { goods: "Стока", material: "Материал", product: "Продукция" } as const;
      return { name: "nalichnosti", sheets: [{ name: "Наличности", header: ["Код", "Име", "Вид", "Мярка", "Количество", "Стойност", "Средна цена", "Минимум"], money: [5, 6],
        rows: list.map((i) => [i.code, i.name, TYPES[i.type] ?? i.type, i.unit, i.qty, i.value, i.qty ? Math.round(i.value / i.qty) : 0, i.min_qty]) }] };
    }
    case "cashflow": {
      const c = await cashFlow(from, to);
      const rows: (string | number)[][] = [["Парични средства в началото", c.opening]];
      for (const g of c.groups) { rows.push([g.label, ""]); for (const i of g.items) rows.push(["   " + i.label, i.amount]); rows.push(["   Общо", g.total]); }
      rows.push(["Нетно изменение", c.net], ["Парични средства в края", c.closing]);
      return { name: `paricen-potok-${from}-${to}`, sheets: [{ name: "Паричен поток", header: ["Показател", "Сума"], money: [1], rows }] };
    }
    case "equity": {
      const e = await equityStatement(y);
      return { name: `sobstven-kapital-${y}`, sheets: [{ name: "Собствен капитал", header: ["Показател", ...EQ_COLS.map((c) => c.label), "Общо"], money: [1, 2, 3, 4, 5],
        rows: e.rows.map((r) => [r.label, ...EQ_COLS.map((c) => r.v[c.key]), EQ_COLS.reduce((s, c) => s + r.v[c.key], 0)]) }] };
    }
    case "costcenters": {
      const g = await profitByCostCenter(await db(), from, to);
      return { name: `obekti-${from}-${to}`, sheets: [
        { name: "Обекти", header: ["Обект", "Приходи", "Разходи", "Резултат"], money: [1, 2, 3], rows: g.map((x) => [x.label, x.income, x.expense, x.profit]) },
        { name: "По сметки", header: ["Обект", "Сметка", "Име", "Сума"], money: [3], rows: g.flatMap((x) => x.accounts.map((a) => [x.label, a.account, a.name, a.amount])) },
      ] };
    }
    case "budget": {
      const b = await budgetReport(y, NOW);
      const used = b.lines.filter((l) => l.used);
      return { name: `budzhet-${y}`, sheets: [
        { name: "План и факт", header: ["Сметка", "Име", "План досега", "Факт досега", "Разлика", "План година", "Прогноза"], money: [2, 3, 4, 5, 6], rows: used.map((l) => [l.code, l.name, l.planYtd, l.factYtd, l.factYtd - l.planYtd, l.planYear, l.forecast]) },
        { name: "План по месеци", header: ["Сметка", "Име", ...MONTHS], money: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], rows: used.map((l) => [l.code, l.name, ...l.plan]) },
        { name: "Факт по месеци", header: ["Сметка", "Име", ...MONTHS], money: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], rows: used.map((l) => [l.code, l.name, ...l.fact]) },
      ] };
    }
    case "nsi": {
      const d = await nsiData(y);
      return { name: `nsi-${y}`, sheets: [{ name: "НСИ", header: ["Показател", "Стойност"], money: [1], rows: [
        ...d.revenue.map((r) => [r.label, r.v]), ["Общо приходи", d.totalRevenue], ...d.expenses.map((r) => [r.label, r.v]), ["Общо разходи", d.totalExpenses],
        ["Начислени заплати", d.salaries], ["Осигуровки работодател", d.social], ["Граждански договори", d.civil], ["Придобити ДМА", d.assetsAcquired], ["Отписани ДМА", d.assetsDisposed], ["Запаси към 31.12", d.stockEnd],
      ] }, { name: "Персонал", header: ["Показател", "Брой"], rows: [["Средносписъчен брой", d.avgEmployees], ["Наети към 31.12", d.endEmployees]] }] };
    }
    case "art73": {
      const rows = await art73(y);
      return { name: `chl73-${y}`, sheets: [{ name: "Чл. 73 ЗДДФЛ", header: ["Име", "ЕГН", "Вид доход", "Код", "Доход", "Нормативни разходи", "Осигуровки", "Удържан данък", "Източник"], money: [4, 5, 6, 7],
        rows: rows.map((r) => [r.name, r.egn, ART73_KINDS[r.kind].label, ART73_KINDS[r.kind].code, r.gross, r.costs, r.insurance, r.tax, r.source]) }] };
    }
  }
  return null;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const out = await build(q.get("r") ?? "", q);
  if (!out) return new NextResponse("Непозната справка", { status: 400 });
  const body = buildXlsx(out.sheets);
  return new NextResponse(Buffer.from(body), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${out.name}.xlsx"` },
  });
}
