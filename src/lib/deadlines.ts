// Срокове по фирми: ДДС, заплати и осигуровки, НОИ, уведомления, годишни декларации
import type { PGlite } from "@electric-sql/pglite";
import { allowedCompanies, dbFor, type CompanyEntry } from "./db";

export type Deadline = { company: CompanyEntry; date: string; title: string; detail: string; href: string; done: boolean; kind: "vat" | "payroll" | "noi" | "hr" | "annual" | "tax" | "task" };

const pad = (n: number) => String(n).padStart(2, "0");
const MN = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
const prevMonth = (y: number, m: number) => (m === 1 ? [y - 1, 12] : [y, m - 1]);
const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);
async function has(pg: PGlite, table: string) {
  return (await pg.query("select 1 from information_schema.tables where table_name=$1", [table])).rows.length > 0;
}

export async function companyDeadlines(c: CompanyEntry, today: string, back = 31, ahead = 75): Promise<Deadline[]> {
  const pg = await dbFor(c.id);
  const from = addDays(today, -back), to = addDays(today, ahead);
  const out: Deadline[] = [];
  const add = (d: Omit<Deadline, "company">) => { if (d.date >= from && d.date <= to) out.push({ ...d, company: c }); };
  const s = (await pg.query<{ vat_registered: boolean }>("select vat_registered from settings limit 1")).rows[0];
  const emps = (await pg.query<{ n: number }>("select count(*)::int n from employees")).rows[0].n;
  const [ty, tm] = today.split("-").map(Number);
  for (let i = -2; i <= 2; i++) {
    const d = new Date(Date.UTC(ty, tm - 1 + i, 1));
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    const [py, pm] = prevMonth(y, m);
    if (s?.vat_registered) {
      const closed = (await pg.query("select 1 from vat_periods where year=$1 and month=$2", [py, pm])).rows.length > 0;
      add({ date: `${y}-${pad(m)}-14`, title: `ДДС декларация за ${MN[pm - 1]}`, detail: "Справка-декларация, дневници и плащане на ДДС", href: `/vat?p=${py}-${pad(pm)}`, done: closed, kind: "vat" });
    }
    if (emps) {
      const run = (await pg.query<{ paid_on: string | null }>("select paid_on::text from payroll_runs where year=$1 and month=$2", [py, pm])).rows[0];
      add({ date: `${y}-${pad(m)}-25`, title: `Осигуровки и Д1/Д6 за ${MN[pm - 1]}`, detail: "Декларации 1 и 6, плащане на данъка и осигуровките", href: `/payroll/declarations?p=${py}-${pad(pm)}`, done: !!run?.paid_on, kind: "payroll" });
    }
  }
  // болнични: Приложение 9 до НОИ до 10-о число на следващия месец
  const sick = (await pg.query<{ id: number; employee_id: number; name: string; date_from: string; noi_sent: string | null }>(
    "select l.id, l.employee_id, e.name, l.date_from::text, l.noi_sent::text from leaves l join employees e on e.id=l.employee_id where l.kind='sick'")).rows;
  for (const l of sick) {
    const [y, m] = l.date_from.split("-").map(Number);
    const n = m === 12 ? `${y + 1}-01-10` : `${y}-${pad(m + 1)}-10`;
    add({ date: n, title: `Приложение 9 за ${l.name}`, detail: "Болничен за изплащане от НОИ", href: `/employees/${l.employee_id}`, done: !!l.noi_sent, kind: "noi" });
  }
  // уведомления за нов или прекратен трудов договор
  const hr = (await pg.query<{ id: number; name: string; start_date: string; notified_at: string | null; end_date: string | null; end_notified_at: string | null }>(
    "select id, name, start_date::text, notified_at::text, end_date::text, end_notified_at::text from employees")).rows;
  for (const e of hr) {
    add({ date: addDays(e.start_date, -1), title: `Уведомление за ${e.name}`, detail: "Нов трудов договор до НАП (ЕТЗ)", href: `/employees/${e.id}/notice`, done: !!e.notified_at, kind: "hr" });
    if (e.end_date) add({ date: addDays(e.end_date, 7), title: `Прекратяване: ${e.name}`, detail: "Уведомление до НАП до 7 дни", href: `/employees/${e.id}/notice?kind=end`, done: !!e.end_notified_at, kind: "hr" });
  }
  // годишни срокове
  for (const y of [ty - 1, ty]) {
    const closed = (await pg.query("select 1 from journal where doc_type='yearclose' and doc_id=$1", [y])).rows.length > 0;
    add({ date: `${y + 1}-02-28`, title: `Справка по чл. 73 ЗДДФЛ за ${y}`, detail: "Изплатени доходи на физически лица", href: "/civil", done: false, kind: "annual" });
    add({ date: `${y + 1}-03-31`, title: `Годишна декларация по ЗКПО за ${y}`, detail: "Декларация и плащане на корпоративния данък", href: `/yearend?y=${y}`, done: closed, kind: "annual" });
    add({ date: `${y + 1}-06-30`, title: `Годишен отчет за ${y} в Търговския регистър`, detail: "Публикуване на годишния финансов отчет", href: `/yearend?y=${y}`, done: false, kind: "annual" });
  }
  if (await has(pg, "zkpo_advance")) {
    const a = (await pg.query<{ mode: string }>("select mode from zkpo_advance where year=$1", [ty])).rows[0];
    if (a?.mode === "quarterly") for (const d of [`${ty}-04-15`, `${ty}-07-15`, `${ty}-10-15`]) add({ date: d, title: "Авансова вноска по ЗКПО", detail: "Тримесечна вноска", href: `/taxes?y=${ty}`, done: d < today, kind: "tax" });
    if (a?.mode === "monthly") for (let m = 4; m <= 12; m++) add({ date: `${ty}-${pad(m)}-15`, title: "Авансова вноска по ЗКПО", detail: "Месечна вноска", href: `/taxes?y=${ty}`, done: `${ty}-${pad(m)}-15` < today, kind: "tax" });
  }
  if (await has(pg, "dividends")) {
    const q = (await pg.query<{ date: string }>("select date::text from dividends")).rows;
    for (const d of q) {
      const [y, m] = d.date.split("-").map(Number);
      const qe = Math.ceil(m / 3) * 3 + 1; // месецът след тримесечието
      const due = new Date(Date.UTC(qe > 12 ? y + 1 : y, (qe > 12 ? qe - 12 : qe), 0)).toISOString().slice(0, 10);
      add({ date: due, title: "Данък върху дивидент", detail: "Внасяне на удържания 5% данък", href: `/taxes?y=${y}`, done: false, kind: "tax" });
    }
  }
  // задачи на потребителя (събиране на документи и др.)
  if (await has(pg, "tasks")) {
    const ts = (await pg.query<{ id: number; title: string; note: string; due: string; href: string }>("select id, title, note, due::text, href from tasks where done_at is null")).rows;
    for (const t of ts) add({ date: t.due, title: t.title, detail: t.note || "Ваша задача", href: t.href || "/tasks", done: false, kind: "task" });
  }
  return out;
}

export async function allDeadlines(today: string) {
  const list = await allowedCompanies();
  const res = await Promise.all(list.map((c) => companyDeadlines(c, today).catch(() => [] as Deadline[])));
  return res.flat().sort((a, b) => a.date.localeCompare(b.date) || a.company.name.localeCompare(b.company.name));
}

const icsEsc = (s: string) => s.replace(/[\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
export function toIcs(list: Deadline[]) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const ev = list.filter((d) => !d.done).map((d, i) => {
    const day = d.date.replace(/-/g, ""), next = addDays(d.date, 1).replace(/-/g, "");
    return ["BEGIN:VEVENT", `UID:${d.company.id}-${d.kind}-${day}-${i}@schetovodstvo`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${icsEsc(`${d.title} · ${d.company.name}`)}`, `DESCRIPTION:${icsEsc(d.detail)}`,
      "BEGIN:VALARM", "TRIGGER:-P2D", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(d.title)}`, "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Schetovodstvo//BG", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Счетоводни срокове", ...ev, "END:VCALENDAR", ""].join("\r\n");
}
