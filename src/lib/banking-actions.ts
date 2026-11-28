"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db, post, unpost } from "./db";
import { checkIban } from "./validate";
import { ensureBanking, lateInterest, LEGAL_MARGIN, nextBankCode, offsetCandidates } from "./banking";
import { getCompany, NOW } from "./queries";
import { mailConfigured, sendMail } from "./mail";
import { logError } from "./errlog";
import { money } from "./format";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- Банкови сметки ----------
export async function saveBankAccount(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureBanking(pg);
  const code = str(fd.get("code")), name = str(fd.get("name")), iban = str(fd.get("iban")).replace(/\s/g, "").toUpperCase();
  const currency = (str(fd.get("currency")) || "EUR").toUpperCase();
  if (!name) back("/bank/accounts", "Дайте име на сметката, например „Сметка в ДСК“.");
  if (iban) { const e = checkIban(iban); if (e) back("/bank/accounts", e); }
  if (!/^[A-Z]{3}$/.test(currency)) back("/bank/accounts", "Валутата е три букви, например EUR или USD.");
  if (code) {
    await pg.query("update bank_accounts set name=$2, iban=$3, active=$4 where code=$1", [code, name, iban, fd.get("active") !== "0"]);
    await pg.query("update accounts set name=$2 where code=$1 and code<>'503'", [code, `Разплащателна сметка – ${name}`]);
    done("/bank/accounts?saved=1");
  }
  await pg.transaction(async (t) => {
    const c = await nextBankCode(t, currency);
    await t.query("insert into accounts (code, name, type) values ($1,$2,'A')", [c, `Разплащателна сметка – ${name}${currency !== "EUR" ? ` (${currency})` : ""}`]);
    await t.query("insert into bank_accounts (code, name, iban, currency) values ($1,$2,$3,$4)", [c, name, iban, currency]);
    await audit(t, "create", "bank_account", null, { code: c, name });
  });
  done("/bank/accounts?saved=1");
}

export async function deleteBankAccount(fd: FormData) {
  await requireRole("accountant");
  const code = str(fd.get("code"));
  if (code === "503") back("/bank/accounts", "Основната сметка не може да се изтрие.");
  const pg = await db();
  if ((await pg.query("select 1 from journal_lines where account=$1 limit 1", [code])).rows.length)
    back("/bank/accounts", "По сметката има движения. Можете да я скриете (неактивна), но не и да я изтриете.");
  await pg.transaction(async (t) => {
    await t.query("delete from bank_accounts where code=$1", [code]);
    await t.query("delete from accounts where code=$1", [code]);
  });
  done("/bank/accounts");
}

// ---------- Прихващане ----------
export async function saveOffset(fd: FormData) {
  await requireRole("accountant");
  const outId = Number(fd.get("out_invoice_id")), inId = Number(fd.get("in_invoice_id")), date = str(fd.get("date")) || NOW.date;
  const third = str(fd.get("third_party"));
  let amount = cents(fd.get("amount"));
  const cand = await offsetCandidates();
  const a = cand.find((c) => c.id === outId && c.kind === "out"), b = cand.find((c) => c.id === inId && c.kind === "in");
  if (!a || !b) return back("/offset", "Изберете отворена фактура за продажба и отворена фактура за покупка.");
  if (a.party_id !== b.party_id && !third) back("/offset", "Фактурите са на различни фирми. Прихващане между три страни изисква тристранно споразумение: попълнете полето за него.");
  const max = Math.min(a.left, b.left);
  if (!amount) amount = max;
  if (amount <= 0 || amount > max) back("/offset", `Сумата трябва да е между 0 и ${money(max)} (по-малкото от двете неплатени салда).`);
  const pg = await db();
  await ensureBanking(pg);
  let id = 0;
  try {
    await pg.transaction(async (t) => {
      id = (await t.query<{ id: number }>("insert into offsets (date, out_invoice_id, in_invoice_id, amount, note, third_party) values ($1,$2,$3,$4,$5,$6) returning id",
        [date, outId, inId, amount, str(fd.get("note")) || null, third || null])).rows[0].id;
      await post(t, date, "offset", id, `Прихващане: ф-ра ${a.number} срещу ф-ра ${b.number}`, [["401", amount, 0], ["411", 0, amount]]);
      await audit(t, "create", "offset", id, { amount, outId, inId });
    });
  } catch (e) { back("/offset", msg(e)); }
  done(`/offset/${id}?saved=1`);
}

export async function deleteOffset(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  try {
    await pg.transaction(async (t) => { await unpost(t, "offset", id); await t.query("delete from offsets where id=$1", [id]); await audit(t, "delete", "offset", id, {}); });
  } catch (e) { back(`/offset/${id}`, msg(e)); }
  done("/offset?deleted=1");
}

// ---------- Лихви за забава ----------
export async function saveBaseRate(fd: FormData) {
  await requireRole("accountant");
  const r = parseFloat(str(fd.get("base_rate")).replace(",", "."));
  if (!Number.isFinite(r) || r < -5 || r > 30) back("/debtors", "Невалиден лихвен процент.");
  const pg = await db();
  await ensureBanking(pg);
  await pg.query("update bank_settings set base_rate=$1 where id=1", [r]);
  done("/debtors?saved=1");
}

/** Начислява лихва за забава по фактура: Дт 411 / Кт 721. Без ДДС (лихвата не е доставка). */
export async function chargeInterest(fd: FormData) {
  await requireRole("accountant");
  const invoiceId = Number(fd.get("invoice_id")), date = str(fd.get("date")) || NOW.date;
  const pg = await db();
  await ensureBanking(pg);
  const inv = (await offsetCandidates()).find((i) => i.id === invoiceId && i.kind === "out");
  if (!inv) return back("/debtors", "Фактурата не е открита или вече е платена.");
  const last = (await pg.query<{ to: string | null }>("select max(date_to)::text \"to\" from interest_charges where invoice_id=$1", [invoiceId])).rows[0].to;
  const from = last ?? inv.due;
  if (date <= from) back("/debtors", "За този период вече има начислена лихва.");
  const base = Number((await pg.query<{ b: string }>("select base_rate::text b from bank_settings where id=1")).rows[0].b);
  const rate = base + LEGAL_MARGIN;
  const li = lateInterest(inv.left, rate, from, date);
  if (li.amount <= 0) back("/debtors", "Лихвата е нула.");
  try {
    await pg.transaction(async (t) => {
      const id = (await t.query<{ id: number }>("insert into interest_charges (invoice_id, date, date_from, date_to, base, rate, amount) values ($1,$2,$3,$4,$5,$6,$7) returning id",
        [invoiceId, date, from, date, inv.left, rate, li.amount])).rows[0].id;
      await post(t, date, "interest", id, `Лихва за забава по ф-ра ${inv.number} (${li.days} дни, ${rate}%)`, [["411", li.amount, 0], ["721", 0, li.amount]]);
    });
  } catch (e) { back("/debtors", msg(e)); }
  done("/debtors?charged=1");
}

export async function deleteInterest(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  try { await pg.transaction(async (t) => { await unpost(t, "interest", id); await t.query("delete from interest_charges where id=$1", [id]); }); }
  catch (e) { back("/debtors", msg(e)); }
  done("/debtors");
}

// ---------- Покани за плащане ----------
export async function sendReminder(fd: FormData) {
  await requireRole("accountant");
  const partyId = Number(fd.get("party_id")), email = str(fd.get("email")), channel = str(fd.get("channel")) || "email";
  const url = `/debtors/${partyId}`;
  const pg = await db();
  await ensureBanking(pg);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back(url, "Имейлът не изглежда правилен.");
  if (email) await pg.query("update parties set email=$2 where id=$1", [partyId, email]);
  const { reminderText } = await import("./reminder");
  const r = await reminderText(partyId);
  if (!r) return back(url, "Няма просрочени фактури към този клиент.");
  if (channel === "email") {
    if (!email) back(url, "Попълнете имейл на клиента.");
    if (!mailConfigured()) back(url, "Изпращането на имейли не е настроено. Използвайте „Отвори в пощата“ или отпечатайте поканата.");
    try {
      const company = await getCompany();
      await sendMail({ to: email, subject: `Покана за плащане – ${company.name}`, text: r.text, html: r.html });
    } catch (e) { logError("reminder-mail", e); back(url, `Писмото не беше изпратено: ${msg(e)}`); }
  }
  await pg.query("insert into reminders (party_id, date, channel, amount, email) values ($1,$2,$3,$4,$5)", [partyId, NOW.date, channel, r.total, email || null]);
  done(`${url}?sent=${channel}`);
}
