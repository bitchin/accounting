// Текст на покана за плащане (за печат, имейл и mailto)
import { debtors } from "./banking";
import { getCompany, NOW } from "./queries";
import { money } from "./format";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const bg = (d: string) => d.split("-").reverse().join(".");

export async function reminderData(partyId: number) {
  const { list, rate } = await debtors();
  const d = list.find((x) => x.party.id === partyId);
  if (!d) return null;
  return { ...d, rate, company: await getCompany() };
}

export async function reminderText(partyId: number) {
  const d = await reminderData(partyId);
  if (!d) return null;
  const c = d.company;
  const deadline = new Date(new Date(NOW.date + "T00:00:00Z").getTime() + 7 * 864e5).toISOString().slice(0, 10);
  const rows = d.invoices.map((i) => `Фактура № ${i.number} от ${bg(i.date)}, падеж ${bg(i.due)}: ${money(i.left)} (${i.daysLate} дни просрочие)`);
  const text = [`Уважаеми партньори от ${d.party.name},`, "",
    `Според нашите счетоводни данни към ${bg(NOW.date)} имате неплатени задължения към ${c.name} с изтекъл падеж:`, "",
    ...rows, "", `Общо: ${money(d.total)}`, "",
    `Моля, преведете сумата до ${bg(deadline)} по сметка ${c.iban || "(IBAN на фирмата)"}${c.bank ? `, ${c.bank}` : ""}.`,
    `След този срок ще начисляваме законна лихва за забава (${String(d.rate).replace(".", ",")}% годишно), която към днешна дата е ${money(d.interest)}.`,
    "Ако вече сте платили, моля, не обръщайте внимание на това писмо.", "", "С уважение,", c.manager || c.name, c.name, c.phone || "", c.email || ""].join("\n");
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:620px;color:#0f172a;font-size:14px;line-height:1.5">
<p>Уважаеми партньори от <b>${esc(d.party.name)}</b>,</p>
<p>Според нашите счетоводни данни към ${bg(NOW.date)} имате неплатени задължения към ${esc(c.name)} с изтекъл падеж:</p>
<table style="border-collapse:collapse;width:100%">${d.invoices.map((i) => `<tr><td style="padding:4px 0">Ф-ра № ${esc(i.number)} от ${bg(i.date)}, падеж ${bg(i.due)}</td><td style="text-align:right">${money(i.left)}</td></tr>`).join("")}
<tr style="font-weight:600;border-top:1px solid #e2e8f0"><td style="padding:6px 0">Общо</td><td style="text-align:right">${money(d.total)}</td></tr></table>
<p>Моля, преведете сумата до <b>${bg(deadline)}</b> по сметка ${esc(c.iban || "")}${c.bank ? `, ${esc(c.bank)}` : ""}.</p>
<p>След този срок ще начисляваме законна лихва за забава (${String(d.rate).replace(".", ",")}% годишно). Ако вече сте платили, моля, не обръщайте внимание на това писмо.</p>
<p>С уважение,<br>${esc(c.manager || "")}<br>${esc(c.name)}</p></div>`;
  return { text, html, total: d.total, deadline, data: d };
}
