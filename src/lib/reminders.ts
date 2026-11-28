// Дневно напомняне по имейл: веднъж на ден след 8:00 българско време, за всяка фирма с включени напомняния
import { dbFor, listCompanies } from "./db";
import { mailConfigured, sendMail } from "./mail";
import { ensureTasks, notices } from "./tasks";
import { todayIso } from "./format";
import { logError } from "./errlog";

const sofiaHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", hour12: false }).format(new Date()));
const dmy = (d: string) => d.split("-").reverse().join(".");

export async function digestText(companyName: string, list: Awaited<ReturnType<typeof notices>>, base = process.env.APP_URL ?? "") {
  const line = (n: (typeof list)[number]) => `• ${n.due ? dmy(n.due) + " – " : ""}${n.title}${n.level === "overdue" ? " (ПРОСРОЧЕНО)" : n.level === "today" ? " (ДНЕС)" : ""}${base ? `\n  ${base}${n.href}` : ""}`;
  return `Здравейте,\n\nНапомняне за ${companyName}:\n\n${list.map(line).join("\n")}\n\nОтбележете свършените задачи в програмата, за да не получавате напомняне за тях.\n`;
}

/** Изпраща дневните напомняния (извиква се на всеки 15 минути от сървъра). */
export async function runReminders(force = false) {
  if (!mailConfigured() || (!force && sofiaHour() < 8)) return 0;
  let sent = 0;
  for (const c of listCompanies()) {
    try {
      const pg = await dbFor(c.id);
      await ensureTasks(pg);
      const s = (await pg.query<{ email_on: boolean; email: string; last_sent: string | null }>("select email_on, email, last_sent::text from reminder_settings where id=1")).rows[0];
      if (!s?.email_on || !s.email || s.last_sent === todayIso()) continue;
      const list = await notices(pg, c, false);
      await pg.query("update reminder_settings set last_sent=$1 where id=1", [todayIso()]);
      if (!list.length) continue;
      const text = await digestText(c.name, list);
      await sendMail({ to: s.email, subject: `Напомняне: ${list.length} ${list.length === 1 ? "задача" : "задачи"} за ${c.name}`, text, html: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") });
      sent++;
    } catch (e) { logError("reminders", e, { company: c.id }); }
  }
  return sent;
}
