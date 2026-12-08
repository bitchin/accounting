// Пътеводител: какво програмата има нужда от потребителя, за да върви счетоводството, с краен срок за всяко.
import { db } from "./db";
import { getCompany, listInvoices, NOW } from "./queries";
import { napCodes } from "./nap-codes";
import { ensureInbox } from "./inbox";
import { ensureTimesheet } from "./timesheet";
import { addDaysIso } from "./format";

export type Need = { key: string; title: string; why: string; href: string; action: string; due: string | null; level: "urgent" | "soon" | "setup" };

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

export async function guideNeeds(): Promise<Need[]> {
  const pg = await db();
  const today = NOW.date, y = NOW.year, m = NOW.month;
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  const ym = `${y}-${pad(m)}`, pym = `${py}-${pad(pm)}`;
  const out: Need[] = [];
  const add = (n: Omit<Need, "level"> & { level?: Need["level"] }) => {
    const level = n.level ?? (n.due && n.due <= addDaysIso(today, 5) ? "urgent" : "soon");
    out.push({ ...n, level });
  };
  const co = await getCompany();
  const nc = await napCodes(pg);
  await ensureTimesheet(pg);
  await ensureInbox(pg);

  // 1) данни за фирмата: без тях няма фактури и декларации
  const miss = [!co.name && "име", !co.eik && "ЕИК", !co.address && "адрес", !co.manager && "управител", !co.iban && "IBAN"].filter(Boolean);
  if (miss.length) add({ key: "company", title: "Попълнете данните за фирмата", why: `Липсват: ${miss.join(", ")}. Излизат във всяка фактура и декларация.`, href: "/settings", action: "Попълни", due: null, level: "setup" });

  const emps = (await pg.query<{ id: number; name: string; egn: string; iban: string | null; start_date: string; end_date: string | null; notified_at: string | null }>(
    "select id, name, egn, iban, start_date::text, end_date::text, notified_at::text from employees where end_date is null or end_date >= $1", [`${py}-${pad(pm)}-01`])).rows;
  if (emps.length && (!nc.kid || !nc.ekatte)) add({ key: "napcodes", title: "Въведете кодовете за НАП (КИД и ЕКАТТЕ)", why: "Без тях Декларация 1 и уведомленията за договорите няма да се приемат.", href: "/settings", action: "Попълни", due: Number(today.slice(8)) <= 25 ? `${y}-${pad(m)}-25` : m === 12 ? `${y + 1}-01-25` : `${y}-${pad(m + 1)}-25`, level: "setup" });
  for (const e of emps) {
    if (!/^\d{10}$/.test(e.egn)) add({ key: `egn${e.id}`, title: `ЕГН на ${e.name}`, why: "Нужно е за декларациите и трудовия договор.", href: `/employees/${e.id}/edit`, action: "Въведи", due: null, level: "setup" });
    if (!e.iban) add({ key: `iban${e.id}`, title: `Банкова сметка на ${e.name}`, why: "Без IBAN заплатата не влиза в банковия файл за превод.", href: `/employees/${e.id}/edit`, action: "Въведи", due: lastDay(y, m), level: "setup" });
    if (!e.notified_at && e.start_date >= addDaysIso(today, -60)) add({ key: `etz${e.id}`, title: `Уведомление до НАП за ${e.name}`, why: "Трудовият договор трябва да е регистриран в НАП преди първия работен ден.", href: `/employees/${e.id}/notice`, action: "Към уведомлението", due: addDaysIso(e.start_date, -1) });
  }

  // 2) документите за месеца
  const inv = await listInvoices();
  const monthDocs = inv.filter((i) => i.date.startsWith(ym));
  if (!monthDocs.some((i) => i.kind === "in") && Number(today.slice(8)) >= 20) add({ key: "buys", title: `Качете покупките за ${MONTHS[m - 1]}`, why: "Още няма нито една получена фактура за месеца. Без тях ДДС и разходите излизат по-големи.", href: "/simple", action: "Качи", due: lastDay(y, m) });
  const prevDocs = inv.filter((i) => i.date.startsWith(pym));
  const vatClosed = (await pg.query("select 1 from vat_periods where year=$1 and month=$2", [py, pm])).rows.length > 0;
  if (co.vat_registered && !vatClosed && Number(today.slice(8)) <= 14)
    add({ key: "vatdocs", title: `Последни документи за ${MONTHS[pm - 1]}`, why: `Фактурите за ${MONTHS[pm - 1]} трябва да са въведени, преди да се подаде ДДС декларацията до 14-о. Въведени: ${prevDocs.length}.`, href: "/simple", action: "Качи", due: `${y}-${pad(m)}-${Number(today.slice(8)) < 10 ? "10" : "14"}` });

  // 3) банката: извлечението засича плащанията
  const lastPay = (await pg.query<{ d: string | null }>("select max(date)::text d from payments")).rows[0].d;
  if (!lastPay || lastPay < addDaysIso(today, -14)) add({ key: "bank", title: "Качете извлечение от банката", why: lastPay ? `Последното плащане е от ${lastPay.split("-").reverse().join(".")}. Плащанията по фактурите не са отбелязани.` : "Още няма нито едно плащане. Извлечението отбелязва кои фактури са платени.", href: "/bank/import", action: "Качи извлечение", due: lastDay(y, m) });

  // 4) плащания, които наближават
  const toPay = inv.filter((i) => i.kind === "in" && i.status !== "paid" && i.doc_type !== "credit" && i.due <= addDaysIso(today, 7));
  if (toPay.length) add({ key: "topay", title: `Платете ${toPay.length} ${toPay.length === 1 ? "фактура" : "фактури"} към доставчици`, why: toPay.slice(0, 3).map((i) => i.party).join(", ") + (toPay.length > 3 ? " и други" : "") + ".", href: "/invoices?tab=in", action: "Виж", due: toPay.map((i) => i.due).sort()[0] });
  const overdue = inv.filter((i) => i.kind === "out" && i.status === "overdue");
  if (overdue.length) add({ key: "debtors", title: overdue.length === 1 ? "1 клиент закъснява с плащане" : `${overdue.length} клиенти закъсняват с плащане`, why: "Изпратете напомняне или начислете лихва за забава.", href: "/debtors", action: "Към длъжниците", due: null, level: "soon" });

  // 5) отсъствия и заплати: в края на месеца
  if (emps.length) {
    const run = (await pg.query<{ approved_at: string | null }>("select approved_at::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
    if (!run?.approved_at && today >= addDaysIso(lastDay(y, m), -5)) add({ key: "absences", title: "Потвърдете отсъствията и одобрете заплатите", why: "Отбележете отпуските и болничните за месеца. После програмата смята заплатите и осигуровките.", href: "/simple#people", action: "Потвърди", due: lastDay(y, m) });
    const sick = (await pg.query<{ id: number; employee_id: number; name: string; date_from: string }>(
      "select l.id, l.employee_id, e.name, l.date_from::text from leaves l join employees e on e.id=l.employee_id where l.kind='sick' and l.noi_sent is null and l.date_from >= $1", [`${py}-${pad(pm)}-01`])).rows;
    for (const l of sick) {
      const [ly, lm] = l.date_from.split("-").map(Number);
      add({ key: `noi${l.id}`, title: `Болничен на ${l.name} към НОИ`, why: "Приложение 9 до НОИ, за да получи служителят обезщетението.", href: `/payroll/noi?id=${l.id}`, action: "Към НОИ", due: lm === 12 ? `${ly + 1}-01-10` : `${ly}-${pad(lm + 1)}-10` });
    }
  }

  // 6) при счетоводителя
  const pending = (await pg.query<{ n: number }>("select count(*)::int n from inbox_docs where status='pending' and not deleted")).rows[0].n;
  if (pending) add({ key: "inbox", title: `${pending} документа чакат счетоводителя`, why: "Качени са, но още не са прегледани и осчетоводени.", href: "/inbox", action: "Виж", due: null, level: "soon" });

  const rank = { urgent: 0, soon: 1, setup: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
}

const MONTHS = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
