import "server-only";
import { PGlite } from "@electric-sql/pglite";
import path from "node:path";
import fs from "node:fs";
import { CHART, EXPENSE_CATS, INCOME_CATS } from "./accounts";
import { calcCivil } from "./civil";
import { accTarget, assetCat, improvementsMap, mi, taxTarget, type AssetIn } from "./assets";
import { calcLines, postingLines, summarize, type DocType, type LineIn, type RcType } from "./invoice-lines";
import { computeMonth, type MonthLine } from "./payroll";
import { loadPayrollInputs, saveSnapshot } from "./payroll-ext";
import { authDisabled, canSee, getUser } from "./auth";
import { userError } from "./user-error";

// ---------- Няколко фирми: всяка фирма е отделна база в data/companies/<id>/pgdata ----------
export type CompanyEntry = { id: string; name: string; eik: string; createdAt: string; legacy?: boolean; demo?: boolean };
const g = globalThis as unknown as { __dbs?: Map<string, Promise<PGlite>> };
export const dataDir = () => process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const regFile = () => path.join(dataDir(), "companies.json");

/** Регистърът на фирмите. При първо пускане старата база (data/pgdata) става първата фирма. */
export function listCompanies(): CompanyEntry[] {
  const f = regFile();
  if (fs.existsSync(f)) {
    let list: CompanyEntry[] | null = null;
    try { const v = JSON.parse(fs.readFileSync(f, "utf8")); if (Array.isArray(v)) list = v; } catch { /* по-долу */ }
    // повреден регистър: спираме, вместо да го презапишем само с демо фирмата (истинските фирми биха „изчезнали“)
    if (!list) throw new Error(`Файлът с фирмите ${f} е повреден. Възстановете го от ${f}.bak.`);
    if (list.length) return list;
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  const legacy = fs.existsSync(path.join(dataDir(), "pgdata"));
  const list: CompanyEntry[] = [{ id: "main", name: DEMO_COMPANY.name, eik: DEMO_COMPANY.eik, createdAt: new Date().toISOString(), legacy, demo: true }];
  saveCompanies(list);
  return list;
}
export function saveCompanies(list: CompanyEntry[]) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const f = regFile(), tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  try { fs.copyFileSync(f, f + ".bak"); } catch { /* още няма файл */ }
  fs.renameSync(tmp, f);
}

/** Фирмите, до които влезлият потребител има достъп (извън заявка, напр. скрипт: всички). */
export async function allowedCompanies(): Promise<CompanyEntry[]> {
  const list = listCompanies();
  if (authDisabled()) return list;
  try { const { cookies } = await import("next/headers"); await cookies(); } catch { return list; /* извън заявка */ }
  const u = await getUser();
  if (!u) { const { redirect } = await import("next/navigation"); redirect("/login"); }
  return list.filter((c) => canSee(u, c.id));
}

/** Активната фирма: от бисквитката `company`, иначе първата, до която потребителят има достъп. */
export async function activeCompanyId(): Promise<string> {
  const list = await allowedCompanies();
  if (!list.length) throw userError("Нямате достъп до нито една фирма. Помолете собственика да ви даде роля.");
  let want: string | undefined;
  try {
    const { cookies } = await import("next/headers");
    want = (await cookies()).get("company")?.value;
  } catch { /* извън заявка (напр. скрипт) */ }
  return list.find((c) => c.id === want)?.id ?? list[0].id;
}

export async function db(): Promise<PGlite> {
  return dbFor(await activeCompanyId());
}

export function dbFor(id: string): Promise<PGlite> {
  g.__dbs ??= new Map();
  let p = g.__dbs.get(id);
  if (!p) {
    p = init(id);
    g.__dbs.set(id, p);
    p.catch(() => g.__dbs!.delete(id));
  }
  return p;
}

/**
 * Вградената база (PGlite) се поврежда, ако два процеса я отворят едновременно (напр. два pm2 процеса или
 * „npm run dev“ и „npm start“ върху едни и същи данни). Затова първият процес взема data/app.lock с номера си.
 */
let lockTaken = false;
function takeLock() {
  if (lockTaken) return;
  const file = path.join(dataDir(), "app.lock");
  fs.mkdirSync(dataDir(), { recursive: true });
  try {
    const pid = Number(fs.readFileSync(file, "utf8").trim());
    if (pid && pid !== process.pid) {
      let alive = true;
      try { process.kill(pid, 0); } catch (e) { alive = (e as NodeJS.ErrnoException).code === "EPERM"; }
      if (alive) throw userError(`Програмата вече работи в друг процес (№ ${pid}) върху същите данни. Две копия едновременно повреждат базата. Спрете другото копие. Ако сте сигурни, че няма такова, изтрийте файла ${file}.`);
    }
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  fs.writeFileSync(file, String(process.pid));
  lockTaken = true;
  const release = () => { try { if (fs.readFileSync(file, "utf8").trim() === String(process.pid)) fs.unlinkSync(file); } catch { /* вече го няма */ } };
  process.once("exit", release);
}

async function init(id: string) {
  takeLock();
  const c = listCompanies().find((x) => x.id === id);
  if (!c) throw new Error(`Няма фирма ${id}`);
  const dir = c.legacy ? dataDir() : path.join(dataDir(), "companies", id);
  fs.mkdirSync(dir, { recursive: true });
  const pg = new PGlite(path.join(dir, "pgdata"));
  await pg.exec(SCHEMA);
  const { rows } = await pg.query<{ n: number }>("select count(*)::int as n from accounts");
  if (rows[0].n === 0) {
    if (c.demo) await seed(pg);
    else for (const [code, name, type] of CHART) await pg.query("insert into accounts values ($1,$2,$3)", [code, name, type]);
  }
  // нови сметки в по-нови версии
  else for (const [code, name, type] of CHART) await pg.query("insert into accounts values ($1,$2,$3) on conflict (code) do nothing", [code, name, type]);
  if (!(await pg.query("select 1 from settings")).rows.length) {
    const d = c.demo ? DEMO_COMPANY : { ...EMPTY_COMPANY, name: c.name, eik: c.eik };
    await pg.query("insert into settings (id, name, eik, vat_no, vat_registered, address, manager, owner, iban, bank, accountant) values (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [d.name, d.eik, d.vat_no, d.vat_registered, d.address, d.manager, d.owner, d.iban, d.bank, d.accountant]);
    if (c.demo) {
      // примерни кодове за файловете към НАП (VIES иска ЕГН на подаващия)
      const { ensureNapCodes } = await import("./nap-codes");
      await ensureNapCodes(pg);
      await pg.query("update settings set manager_egn=$1, city=$2, postcode=$3, kid=$4, ekatte=$5 where id=1", [DEMO_MANAGER_EGN, "Кюстендил", "2500", "1083", "41112"]);
    }
  }
  const { refreshAllFiscalOnce } = await import("./fiscal-db");
  await refreshAllFiscalOnce(pg);
  const { dedupePartiesOnce } = await import("./parties");
  await dedupePartiesOnce(pg);
  return pg;
}

const DEMO_MANAGER_EGN = "8001015503";
const EMPTY_COMPANY = { name: "", eik: "", vat_no: "", vat_registered: false, address: "", manager: "", owner: "", iban: "", bank: "", accountant: "" };
const DEMO_COMPANY = { name: "Слънчеви Ябълки ООД", eik: "205123456", vat_no: "BG205123456", vat_registered: true, address: "гр. Кюстендил, ул. Овощна 12", manager: "Пламен Петров", owner: "Пламен", iban: "BG80BNBG96611020345678", bank: "Примерна банка АД", accountant: "" };

const SCHEMA = `
create table if not exists settings (
  id int primary key default 1 check (id = 1), name text not null default '', eik text not null default '', vat_no text not null default '',
  vat_registered boolean not null default false, address text not null default '', manager text not null default '', owner text not null default '',
  iban text not null default '', bank text not null default '', accountant text not null default '', email text not null default '', phone text not null default '');
create table if not exists accounts (code text primary key, name text not null, type text not null);
create table if not exists parties (id serial primary key, name text not null, eik text, vat_no text, country text default 'BG');
create table if not exists invoices (
  id serial primary key, kind text not null check (kind in ('out','in')), number text not null,
  party_id int not null references parties(id), date date not null, due date not null,
  description text not null, category text not null, net int not null, vat int not null, vat_rate int not null,
  created_at timestamptz default now());
alter table invoices add column if not exists payment_method text not null default 'bank';
-- Издадена фактура, за която НЕ е издаден касов бон (платена по банка): не е в оборота на касовия апарат.
alter table invoices add column if not exists no_receipt boolean not null default false;
create table if not exists payments (
  id serial primary key, date date not null, direction text not null check (direction in ('in','out')),
  amount int not null, description text not null, invoice_id int references invoices(id), counter_account text);
create table if not exists employees (
  id serial primary key, name text not null, egn text not null, role text not null, start_date date not null,
  gross int not null, hours int not null default 8, leave_per_year int not null default 20, created_at timestamptz default now());
create table if not exists leaves (
  id serial primary key, employee_id int not null references employees(id), kind text not null check (kind in ('paid','unpaid','sick')),
  date_from date not null, date_to date not null, note text);
create table if not exists payroll_runs (year int not null, month int not null, approved_at timestamptz, primary key (year, month));
create table if not exists vat_periods (year int not null, month int not null, closed_at timestamptz default now(), primary key (year, month));
-- картон на контрагента: адрес, имейл, телефон, МОЛ, IBAN и банка, срок на плащане, категория по подразбиране
alter table parties add column if not exists address text;
alter table parties add column if not exists email text;
alter table parties add column if not exists phone text;
alter table parties add column if not exists mol text;
alter table parties add column if not exists iban text;
alter table parties add column if not exists bank text;
alter table parties add column if not exists pay_days int;
alter table parties add column if not exists default_category text;
alter table parties add column if not exists note text;
-- запомнени правила за контиране на банкови редове без фактура (по IBAN или име на насрещната страна)
create table if not exists bank_rules (id serial primary key, rule_key text not null, direction text not null, account text not null, uses int not null default 1, updated_at timestamptz default now(), unique (rule_key, direction));
-- артикул и отстъпка на ред от фактура; баркод на артикул; отстъпка по подразбиране за клиент
alter table parties add column if not exists discount_pct numeric not null default 0;
-- номер на касовата бележка (фискален бон) при плащане в брой или с карта
alter table payments add column if not exists receipt_no text;
-- протоколи по чл. 117 ЗДДС без фактура: лични нужди (чл. 6, ал. 3) и корекция на данъчен кредит при брак и липси (чл. 79)
create table if not exists vat_protocols (id serial primary key, kind text not null check (kind in ('personal','art79')), number text not null, date date not null,
  description text not null, base int not null, vat_rate int not null default 20, vat int not null, account text not null default '609', note text, created_at timestamptz default now());
alter table payments add column if not exists vat_year int;
-- отчет от касов апарат (периодичен отчет на фискалното устройство за един месец): суми в евроцентове по данъчни групи
create table if not exists fiscal_reports (id serial primary key, device text not null default '', fm text not null default '', date_from date not null, date_to date not null,
  first_block text not null default '', last_block text not null default '', amounts jsonb not null, account text not null default '704', note text, created_at timestamptz default now());
alter table employees add column if not exists end_date date;
alter table employees add column if not exists end_reason text;
alter table employees add column if not exists notified_at date;
alter table employees add column if not exists end_notified_at date;
alter table payroll_runs add column if not exists paid_on date;
alter table payments add column if not exists money_account text not null default '503';
alter table payments add column if not exists fiscal_id int;
alter table payments add column if not exists stmt_key text;
create table if not exists offsets (id serial primary key, date date not null, out_invoice_id int not null, in_invoice_id int not null, amount int not null, note text, created_at timestamptz default now());
alter table payments add column if not exists vat_month int;
create table if not exists journal (id serial primary key, date date not null, doc_type text not null, doc_id int, description text not null);
create table if not exists journal_lines (
  id serial primary key, entry_id int not null references journal(id) on delete cascade, account text not null references accounts(code),
  debit int not null default 0, credit int not null default 0);
create table if not exists assets (
  id serial primary key, name text not null, category text not null, account text not null, acquired_on date not null,
  cost int not null, years int not null, inventory_no text, invoice_id int, source_account text, disposed_on date);
alter table employees add column if not exists prior_months int not null default 0;
alter table employees add column if not exists class_pct numeric not null default 0.6;
alter table employees add column if not exists iban text;
alter table leaves add column if not exists sheet_no text;
alter table leaves add column if not exists sheet_issued_on date;
alter table leaves add column if not exists inbound_no text;
alter table leaves add column if not exists inbound_on date;
alter table leaves add column if not exists sick_reason text;
alter table leaves add column if not exists noi_sent date;
create table if not exists pay_items (
  id serial primary key, employee_id int not null references employees(id), year int not null, month int not null,
  kind text not null check (kind in ('bonus','deduction','advance')), amount int not null, note text, payment_id int);
create table if not exists civil_contracts (
  id serial primary key, name text not null, egn text not null, description text not null, date date not null, amount int not null,
  insured boolean not null default true, iban text, paid_on date, created_at timestamptz default now());
create table if not exists doc_templates (
  id serial primary key, name text not null, category text not null, body text not null, builtin_key text, updated_at timestamptz default now());
create table if not exists generated_docs (
  id serial primary key, template_id int, name text not null, employee_id int, body text not null, created_at timestamptz default now());
create table if not exists warehouses (id serial primary key, name text not null);
create table if not exists stock_items (
  id serial primary key, code text not null, name text not null, unit text not null default 'бр.', type text not null check (type in ('goods','material','product')),
  price int not null default 0, vat_rate int not null default 20, min_qty numeric not null default 0, created_at timestamptz default now());
create table if not exists stock_moves (
  id serial primary key, date date not null, type text not null, warehouse_id int not null, to_warehouse_id int, invoice_id int,
  source text, note text, created_at timestamptz default now());
create table if not exists stock_move_lines (
  id serial primary key, move_id int not null references stock_moves(id) on delete cascade, item_id int not null references stock_items(id),
  warehouse_id int not null, qty numeric not null, amount int not null);
insert into warehouses (name) select 'Основен склад' where not exists (select 1 from warehouses);
create table if not exists depr_runs (year int not null, month int not null, created_at timestamptz default now(), primary key (year, month));
create table if not exists depr_lines (
  asset_id int not null references assets(id), year int not null, month int not null,
  amount int not null default 0, tax_amount int not null default 0, primary key (asset_id, year, month));
alter table journal add column if not exists doc_no text;
alter table journal add column if not exists party_id int;
-- аналитичност на реда: контрагент, валута и количество
alter table journal_lines add column if not exists party_id int;
alter table journal_lines add column if not exists currency text;
alter table journal_lines add column if not exists qty numeric;
-- попълване на аналитиката за по-стари записи по фактури и плащания по фактури
update journal j set doc_no=i.number, party_id=i.party_id from invoices i where j.doc_type='invoice' and j.doc_id=i.id and j.doc_no is null;
update journal j set doc_no=i.number, party_id=i.party_id from payments p join invoices i on i.id=p.invoice_id where j.doc_type='payment' and j.doc_id=p.id and j.doc_no is null;
update journal_lines l set party_id=j.party_id from journal j where l.entry_id=j.id and l.party_id is null and j.party_id is not null;
create table if not exists journal_templates (id serial primary key, name text not null, description text not null default '', lines jsonb not null);
alter table invoices add column if not exists doc_type text not null default 'invoice';
alter table invoices add column if not exists ref_invoice_id int;
alter table invoices add column if not exists rc_type text;
alter table invoices add column if not exists rc_vat int not null default 0;
alter table invoices add column if not exists protocol_no text;
alter table invoices add column if not exists vat_reason text;
alter table settings add column if not exists next_invoice_no bigint;
create table if not exists invoice_lines (
  id serial primary key, invoice_id int not null references invoices(id) on delete cascade, pos int not null default 1,
  description text not null default '', unit text not null default 'бр.', qty numeric not null default 1, price int not null default 0,
  vat_rate int not null default 20, vat_reason text, category text not null default '', net int not null default 0, vat int not null default 0);
insert into invoice_lines (invoice_id, pos, description, unit, qty, price, vat_rate, vat_reason, category, net, vat)
  select i.id, 1, i.description, 'бр.', 1, i.net, i.vat_rate,
    case when i.vat_rate = 0 then (case when i.kind = 'out' and p.country <> 'BG' then 'vod' else 'exempt' end) end, i.category, i.net, i.vat
  from invoices i join parties p on p.id = i.party_id
  where not exists (select 1 from invoice_lines l where l.invoice_id = i.id);
alter table settings add column if not exists locked_until date;
create table if not exists audit_log (
  id serial primary key, at timestamptz not null default now(), "user" text not null default '', action text not null,
  entity text not null default '', entity_id text, details jsonb);
create index if not exists audit_log_at on audit_log (at desc);
-- валути, касова отчетност, внос, частичен данъчен кредит
alter table invoices add column if not exists currency text not null default 'EUR';
alter table invoices add column if not exists fx_rate numeric not null default 1;
alter table invoices add column if not exists cur_total int;
alter table invoices add column if not exists partial_credit boolean not null default false;
alter table invoice_lines add column if not exists cur_price int;
-- артикул и отстъпка на ред от фактура; баркод на артикул
alter table invoice_lines add column if not exists item_id int;
alter table invoice_lines add column if not exists discount_pct numeric not null default 0;
alter table stock_items add column if not exists barcode text;
alter table settings add column if not exists vat_cash boolean not null default false;
alter table settings add column if not exists vat_coef numeric;
create table if not exists fx_rates (date date not null, ccy text not null, rate numeric not null, source text not null default 'ръчно', primary key (date, ccy));
create table if not exists fx_reval (id serial primary key, date date not null, note text not null default '', created_at timestamptz default now());
create table if not exists fx_reval_lines (reval_id int not null references fx_reval(id) on delete cascade, invoice_id int, account text not null, ccy text not null, cur_amount int not null default 0, rate numeric not null, diff int not null);
create table if not exists vat_coef_year (year int primary key, coef numeric not null, correction int not null default 0, applied_month int);
-- документи по закона: анулиране, дата на данъчно събитие, история на подадените ДДС декларации
alter table invoices add column if not exists tax_date date;
alter table invoices add column if not exists annulled_at timestamptz;
alter table invoices add column if not exists annul_reason text;
create table if not exists vat_filings (id serial primary key, year int not null, month int not null, version int not null,
  closed_at timestamptz not null default now(), reopened_at timestamptz, reopen_reason text, totals jsonb, prev_lock date, locked_to date);
insert into vat_filings (year, month, version, closed_at)
  select v.year, v.month, 1, v.closed_at from vat_periods v where not exists (select 1 from vat_filings f where f.year=v.year and f.month=v.month);
-- сторно: връзка към сторнирания запис
alter table journal add column if not exists reverses_id int;
-- още видове отсъствия: друг платен отпуск (чл. 157, 169 КТ) и отпуск за дете (чл. 164, 163, ал. 8 КТ)
alter table leaves drop constraint if exists leaves_kind_check;
alter table leaves add constraint leaves_kind_check check (kind in ('paid','other_paid','unpaid','sick','child'));
-- неизползван отпуск от години преди програмата
alter table employees add column if not exists leave_carry int not null default 0;
alter table employees add column if not exists leave_carry_year int;
`;

export type Tx = Pick<PGlite, "query">;

export async function post(t: Tx, date: string, docType: string, docId: number | null, description: string, lines: [string, number, number][]) {
  const d = lines.reduce((s, l) => s + l[1], 0), c = lines.reduce((s, l) => s + l[2], 0);
  if (d !== c) throw new Error(`Неравен запис: Дт ${d} ≠ Кт ${c}`);
  await assertOpen(t, date);
  const { rows } = await t.query<{ id: number }>("insert into journal (date, doc_type, doc_id, description) values ($1,$2,$3,$4) returning id", [date, docType, docId, description]);
  for (const [acc, dr, cr] of lines) if (dr || cr)
    await t.query("insert into journal_lines (entry_id, account, debit, credit) values ($1,$2,$3,$4)", [rows[0].id, acc, dr, cr]);
  await analytics(t, rows[0].id, docType, docId);
  await audit(t, "post", docType, docId, { date, description, amount: d });
}

/**
 * Аналитика на записа: номер на документа и контрагент (на записа и на всеки ред), валута на документа и количество при складови движения.
 * Попълва се сама за фактури, плащания по фактури, складови движения и протоколи по ДДС.
 */
async function analytics(t: Tx, entryId: number, docType: string, docId: number | null) {
  if (!docId) return;
  if (docType === "invoice") {
    await t.query("update journal j set doc_no=i.number, party_id=i.party_id from invoices i where j.id=$1 and i.id=$2", [entryId, docId]);
    await t.query("update journal_lines l set party_id=j.party_id, currency=case when i.currency is distinct from 'EUR' then i.currency end from journal j, invoices i where l.entry_id=$1 and j.id=$1 and i.id=$2", [entryId, docId]);
  } else if (docType === "payment") {
    await t.query("update journal j set doc_no=i.number, party_id=i.party_id from payments p join invoices i on i.id=p.invoice_id where j.id=$1 and p.id=$2", [entryId, docId]);
    await t.query("update journal_lines l set party_id=j.party_id from journal j where l.entry_id=$1 and j.id=$1 and j.party_id is not null", [entryId]);
  } else if (docType === "stock") {
    await t.query("update journal set doc_no=$2 where id=$1", [entryId, String(docId)]);
    const q = (await t.query<{ n: string; q: string | null; inv: number | null }>("select count(distinct l.item_id)::text n, sum(abs(l.qty))::text q, max(m.invoice_id) inv from stock_move_lines l join stock_moves m on m.id=l.move_id where l.move_id=$1", [docId])).rows[0];
    if (q?.n === "1" && q.q) await t.query("update journal_lines set qty=$2 where entry_id=$1", [entryId, q.q]);
    if (q?.inv) await t.query("update journal j set party_id=i.party_id from invoices i where j.id=$1 and i.id=$2", [entryId, q.inv]);
  } else if (docType === "fiscal") {
    await t.query("update journal j set doc_no=coalesce(nullif(f.last_block,''), f.id::text) from fiscal_reports f where j.id=$1 and f.id=$2", [entryId, docId]);
  } else if (docType === "vat_protocol") {
    await t.query("update journal j set doc_no=v.number from vat_protocols v where j.id=$1 and v.id=$2", [entryId, docId]);
  }
}

// ---------- Заключен период и дневник на действията ----------
const bgDate = (d: string) => d.slice(0, 10).split("-").reverse().join(".");
/** Датата, до която (включително) периодът е заключен, или null. */
export async function lockedUntil(t: Tx): Promise<string | null> {
  const { rows } = await t.query<{ d: string | null }>("select to_char(locked_until, 'YYYY-MM-DD') as d from settings where id=1");
  return rows[0]?.d ?? null;
}
/** Хвърля грешка, ако датата е в заключен период. */
export async function assertOpen(t: Tx, date: string) {
  const lu = await lockedUntil(t);
  if (lu && date.slice(0, 10) <= lu)
    throw userError(`Периодът до ${bgDate(lu)} е заключен. Документ с дата ${bgDate(date)} не може да се записва, променя или изтрива. [Отключете периода](/settings#lock) от „Данни за фирмата“, ако наистина трябва.`);
}
/** Записва действие в дневника (кой, какво, кога). Не спира работата при грешка. */
export async function audit(t: Tx, action: string, entity: string, entityId: number | string | null, details?: Record<string, unknown>) {
  let who = "система";
  try { const u = await getUser(); if (u) who = u.username; } catch { /* извън заявка */ }
  await t.query(`insert into audit_log ("user", action, entity, entity_id, details) values ($1,$2,$3,$4,$5)`,
    [who, action, entity, entityId == null ? null : String(entityId), details ? JSON.stringify(details) : null]);
}

export function invoiceLines(kind: "out" | "in", category: string, net: number, vat: number): [string, number, number][] {
  if (kind === "out") {
    const acc = INCOME_CATS.find((c) => c.key === category)?.account ?? "702";
    return [["411", net + vat, 0], [acc, 0, net], ["4532", 0, vat]];
  }
  const acc = EXPENSE_CATS.find((c) => c.key === category)?.account ?? "609";
  return [[acc, net, 0], ["4531", vat, 0], ["401", 0, net + vat]];
}

export type InvoiceDoc = {
  kind: "out" | "in"; number: string; partyId: number; date: string; due: string; description?: string; category?: string;
  paymentMethod?: import("./invoice-payment").PaymentMethod;
  /** Продажба без касов бон (платена по банка): не влиза в оборота на касовия апарат. */
  noReceipt?: boolean;
  /** Стар начин: един ред с основа и ставка. */
  net?: number; vatRate?: number;
  /** Нов начин: няколко реда (цена в центове, без знак). */
  lines?: LineIn[];
  docType?: DocType; refInvoiceId?: number | null; rcType?: RcType | null; protocolNo?: string | null;
  /** Валута на цените (по подразбиране EUR) и курс: единици валута за 1 EUR (както ЕЦБ). */
  currency?: string; fxRate?: number;
  /** Покупка с право на частичен данъчен кредит (чл. 73 ЗДДС). */
  partialCredit?: boolean;
  /** Дата на данъчното събитие (доставката), ако е различна от датата на издаване. */
  taxDate?: string | null;
};

/** Записва редовете и обобщението във фактурата и я осчетоводява наново. */
export async function writeInvoice(t: Tx, id: number | null, v: InvoiceDoc): Promise<number> {
  let input = v.lines;
  if (!input?.length) {
    const rate = v.vatRate ?? 20;
    let reason: LineIn["vat_reason"] = null;
    if (rate === 0) {
      const c = (await t.query<{ country: string }>("select country from parties where id=$1", [v.partyId])).rows[0]?.country ?? "BG";
      reason = v.kind === "out" && c !== "BG" ? "vod" : "exempt";
    }
    input = [{ description: v.description ?? "", unit: "бр.", qty: 1, price: Math.abs(v.net ?? 0), vat_rate: rate, vat_reason: reason, category: v.category ?? "" }];
  }
  const docType = v.docType ?? "invoice";
  const curLines = calcLines(input, docType === "credit" ? -1 : 1);
  // Чуждестранна валута: редовете се въвеждат във валутата и се преизчисляват в евро по курса към датата.
  const ccy = v.currency && v.currency !== "EUR" && v.fxRate && v.fxRate > 0 ? v.currency : "EUR";
  const rate = ccy === "EUR" ? 1 : v.fxRate!;
  const lines = ccy === "EUR" ? curLines : curLines.map((l) => {
    const net = Math.round(l.net / rate);
    return { ...l, price: Math.round(l.price / rate), net, vat: Math.round((net * l.vat_rate) / 100) };
  });
  const curTotal = ccy === "EUR" ? null : curLines.reduce((t, l) => t + l.net + l.vat, 0);
  const s = summarize(lines);
  const rc = v.kind === "in" && v.rcType ? v.rcType : null;
  const vat = rc ? 0 : s.vat, rcVat = rc ? s.vat : 0;
  const description = v.description || s.description;
  const before = id ? (await t.query<{ date: string; kind: string }>("select date::text, kind from invoices where id=$1", [id])).rows[0] : undefined;
  const vals = [v.kind, v.number, v.partyId, v.date, v.due, description, v.category || s.category, s.net, vat, s.vatRate, docType, v.refInvoiceId ?? null, rc, rcVat, v.protocolNo ?? null, s.vatReason];
  if (id) {
    await t.query(`update invoices set kind=$2, number=$3, party_id=$4, date=$5, due=$6, description=$7, category=$8, net=$9, vat=$10, vat_rate=$11,
      doc_type=$12, ref_invoice_id=$13, rc_type=$14, rc_vat=$15, protocol_no=$16, vat_reason=$17 where id=$1`, [id, ...vals]);
    await t.query("delete from invoice_lines where invoice_id=$1", [id]);
    await unpost(t, "invoice", id);
  } else {
    id = (await t.query<{ id: number }>(`insert into invoices (kind, number, party_id, date, due, description, category, net, vat, vat_rate, doc_type, ref_invoice_id, rc_type, rc_vat, protocol_no, vat_reason)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`, vals)).rows[0].id;
  }
  for (const [i, l] of lines.entries())
    await t.query("insert into invoice_lines (invoice_id, pos, description, unit, qty, price, vat_rate, vat_reason, category, net, vat, cur_price, item_id, discount_pct) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
      [id, i + 1, l.description, l.unit, l.qty, l.price, l.vat_rate, l.vat_reason, l.category || s.category, l.net, l.vat, ccy === "EUR" ? null : curLines[i].price, l.item_id ?? null, l.discount ?? 0]);
  await t.query("update invoices set currency=$2, fx_rate=$3, cur_total=$4, partial_credit=$5, tax_date=$6 where id=$1", [id, ccy, rate, curTotal, v.kind === "in" && !!v.partialCredit, v.taxDate && v.taxDate !== v.date ? v.taxDate : null]);
  if (v.paymentMethod) await t.query("update invoices set payment_method=$2 where id=$1", [id, v.paymentMethod]);
  if (v.noReceipt !== undefined) await t.query("update invoices set no_receipt=$2 where id=$1", [id, v.kind === "out" && v.noReceipt]);
  const what = docType === "credit" ? "кредитно известие" : docType === "debit" ? "дебитно известие" : "ф-ра";
  await post(t, v.date, "invoice", id, `${v.kind === "out" ? "Продажба" : "Покупка"}: ${what} ${v.number}${rc ? " (самоначисляване)" : ""}`, postingLines(v.kind, lines, !!rc));
  // издадена фактура: отчетът от касовия апарат за периода се преизчислява (фактури с касов бон)
  if (v.kind === "out" || before?.kind === "out") {
    const { refreshFiscalFor } = await import("./fiscal-db");
    await refreshFiscalFor(t, v.date, before?.date ?? "");
  }
  return id;
}

/** Осчетоводява наново записана фактура по редовете ѝ (при възстановяване на анулирана). */
export async function repostInvoice(t: Tx, id: number) {
  const i = (await t.query<{ kind: "out" | "in"; number: string; date: string; doc_type: string; rc_type: string | null }>("select kind, number, date::text, doc_type, rc_type from invoices where id=$1", [id])).rows[0];
  if (!i) return;
  const lines = (await t.query<{ net: number; vat: number; category: string; vat_rate: number; vat_reason: string | null }>("select net, vat, category, vat_rate, vat_reason from invoice_lines where invoice_id=$1 order by pos, id", [id])).rows;
  const what = i.doc_type === "credit" ? "кредитно известие" : i.doc_type === "debit" ? "дебитно известие" : "ф-ра";
  const rc = i.kind === "in" && !!i.rc_type;
  await post(t, i.date, "invoice", id, `${i.kind === "out" ? "Продажба" : "Покупка"}: ${what} ${i.number}${rc ? " (самоначисляване)" : ""}`, postingLines(i.kind, lines as Parameters<typeof postingLines>[1], rc));
}

export async function createInvoice(t: Tx, v: InvoiceDoc) {
  return writeInvoice(t, null, v);
}

/** Следващ номер за издадени документи: 10 цифри, общ за фактури, известия и протоколи. */
export async function nextDocNumber(t: Tx): Promise<string> {
  const { rows } = await t.query<{ n: string | null; s: string | null }>(`
    select greatest(
      (select max(number::bigint) from invoices where kind='out' and number ~ '^[0-9]{1,18}$'),
      (select max(protocol_no::bigint) from invoices where protocol_no ~ '^[0-9]{1,18}$'),
      (select max(number::bigint) from vat_protocols where number ~ '^[0-9]{1,18}$'))::text n,
      (select next_invoice_no::text from settings where id=1) s`);
  const next = Math.max(Number(rows[0].n ?? 0) + 1, Number(rows[0].s ?? 0));
  return String(next || 1).padStart(10, "0");
}

/** Има ли вече документ със същия номер (издадени: за цялата фирма; получени: от същия доставчик). */
export async function duplicateNumber(t: Tx, kind: "out" | "in", number: string, partyId: number, exceptId?: number) {
  const { rows } = await t.query(kind === "out"
    ? "select 1 from invoices where kind='out' and ltrim(number,'0')=ltrim($1,'0') and id<>$2"
    : "select 1 from invoices where kind='in' and party_id=$3 and ltrim(number,'0')=ltrim($1,'0') and id<>$2", kind === "out" ? [number, exceptId ?? 0] : [number, exceptId ?? 0, partyId]);
  return rows.length > 0;
}

export async function createPayment(t: Tx, v: { date: string; direction: "in" | "out"; amount: number; description: string; invoiceId?: number | null; counterAccount?: string | null; vatPeriod?: [number, number]; moneyAccount?: string }) {
  // Плащане на ДДС без посочен период: приемаме, че е за предходния месец (срокът е 14-о число).
  if (v.invoiceId && (await t.query("select 1 from invoices where id=$1 and annulled_at is not null", [v.invoiceId])).rows.length)
    throw userError("Фактурата е анулирана. Плащане по нея не може да се записва.");
  let vp = v.vatPeriod;
  if (!vp && v.counterAccount === "4539") { const [y, m] = v.date.split("-").map(Number); vp = m === 1 ? [y - 1, 12] : [y, m - 1]; }
  const { rows } = await t.query<{ id: number }>(
    "insert into payments (date, direction, amount, description, invoice_id, counter_account, vat_year, vat_month, money_account) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
    [v.date, v.direction, v.amount, v.description, v.invoiceId ?? null, v.counterAccount ?? null, vp?.[0] ?? null, vp?.[1] ?? null, v.moneyAccount ?? "503"]);
  await postPayment(t, rows[0].id, { ...v, moneyAccount: v.moneyAccount ?? "503" });
  return rows[0].id;
}

export async function postPayment(t: Tx, id: number, v: { date: string; direction: "in" | "out"; amount: number; description: string; invoiceId?: number | null; counterAccount?: string | null; moneyAccount?: string }) {
  let counter = v.counterAccount ?? "498";
  if (v.invoiceId) counter = v.direction === "in" ? "411" : "401";
  const money = v.moneyAccount ?? "503";
  const lines: [string, number, number][] = v.direction === "in" ? [[money, v.amount, 0], [counter, 0, v.amount]] : [[counter, v.amount, 0], [money, 0, v.amount]];
  await post(t, v.date, "payment", id, v.description, lines);
}

/** Изтрива счетоводните записи на документ (при редакция или изтриване). */
export async function unpost(t: Tx, docType: string, docId: number) {
  const { rows } = await t.query<{ d: string | null }>("select to_char(min(date), 'YYYY-MM-DD') as d from journal where doc_type=$1 and doc_id=$2", [docType, docId]);
  if (!rows[0]?.d) return;
  await assertOpen(t, rows[0].d);
  await assertNotReversed(t, (await t.query<{ id: number }>("select id from journal where doc_type=$1 and doc_id=$2", [docType, docId])).rows.map((r) => r.id));
  await t.query("delete from journal where doc_type=$1 and doc_id=$2", [docType, docId]);
  await audit(t, "unpost", docType, docId, { date: rows[0].d });
}

/** Спира промяната или изтриването на запис, който е сторниран: сторното би останало без оригинал. */
export async function assertNotReversed(t: Tx, ids: number[]) {
  if (!ids.length) return;
  const r = (await t.query<{ id: number; rev: number }>("select id, reverses_id rev from journal where reverses_id = any($1::int[]) order by id limit 1", [ids])).rows[0];
  if (r) throw userError(`Запис № ${r.rev} е сторниран със запис № ${r.id}. Документът не може да се променя или изтрива, докато сторното съществува. Изтрийте първо сторно записа или направете корекцията с нов запис.`);
}

/** Месецът е приключен по ДДС: фактурите в него не трябва да се променят. */
export async function vatLocked(t: Tx, date: string) {
  const [y, m] = date.split("-").map(Number);
  return (await t.query("select 1 from vat_periods where year=$1 and month=$2", [y, m])).rows.length > 0;
}

/** Осчетоводява граждански договор. */
export async function postCivil(t: Tx, id: number) {
  const c = (await t.query<{ name: string; date: string; amount: number; insured: boolean }>("select name, date::text, amount, insured from civil_contracts where id=$1", [id])).rows[0];
  const x = calcCivil(c.amount, c.insured);
  await post(t, c.date, "civil", id, `Граждански договор: ${c.name}`, [["602", c.amount, 0], ["422", 0, c.amount]]);
  await post(t, c.date, "civil", id, `Удръжки по граждански договор: ${c.name}`, [["422", x.empTotal + x.tax, 0], ["4611", 0, x.empPension], ["4613", 0, x.empDzpo], ["4612", 0, x.empZo], ["4542", 0, x.tax]]);
  if (x.erTotal) await post(t, c.date, "civil", id, `Осигуровки от фирмата по граждански договор: ${c.name}`, [["605", x.erTotal, 0], ["4611", 0, x.erPension], ["4613", 0, x.erDzpo], ["4612", 0, x.erZo]]);
}

// ---------- Дълготрайни активи ----------
/** Записва актив. Ако идва от фактура за покупка, стойността се прехвърля от сметката на фактурата към сметката на актива. */
export async function createAsset(t: Tx, v: { name: string; category: string; acquiredOn: string; cost: number; years: number; inventoryNo?: string; invoiceId?: number | null }) {
  const cat = assetCat(v.category);
  let source = "498";
  if (v.invoiceId) {
    const inv = (await t.query<{ category: string }>("select category from invoices where id=$1 and kind='in'", [v.invoiceId])).rows[0];
    if (inv) source = EXPENSE_CATS.find((c) => c.key === inv.category)?.account ?? "609";
  }
  const { rows } = await t.query<{ id: number }>(
    "insert into assets (name, category, account, acquired_on, cost, years, inventory_no, invoice_id, source_account) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
    [v.name, cat.key, cat.account, v.acquiredOn, v.cost, v.years, v.inventoryNo ?? "", v.invoiceId ?? null, source]);
  const id = rows[0].id;
  if (source !== cat.account) await post(t, v.acquiredOn, "asset", id, `Заведен актив: ${v.name}`, [[cat.account, v.cost, 0], [source, 0, v.cost]]);
  return id;
}

/** Начислява амортизацията за месеца за всички активи (с наваксване на пропуснати месеци). */
export async function runDepreciation(t: Tx, y: number, m: number) {
  const idx = mi(y, m);
  const { rows: assets } = await t.query<AssetIn>("select id, category, acquired_on::text, cost, years, disposed_on::text from assets");
  const imps = await improvementsMap(t);
  for (const a of assets) a.improvements = imps.get(a.id) ?? [];
  const { rows: done } = await t.query<{ asset_id: number; a: number; x: number }>("select asset_id, sum(amount)::int a, sum(tax_amount)::int x from depr_lines group by asset_id");
  let total = 0;
  for (const a of assets) {
    const prev = done.find((d) => d.asset_id === a.id);
    const amt = accTarget(a, idx) - (prev?.a ?? 0), tax = taxTarget(a, idx) - (prev?.x ?? 0);
    if (amt || tax) {
      await t.query("insert into depr_lines (asset_id, year, month, amount, tax_amount) values ($1,$2,$3,$4,$5)", [a.id, y, m, amt, tax]);
      total += amt;
    }
  }
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (total) await post(t, last, "depr", y * 100 + m, `Амортизация за ${String(m).padStart(2, "0")}.${y}`, total > 0 ? [["603", total, 0], ["241", 0, total]] : [["241", -total, 0], ["603", 0, -total]]);
  await t.query("insert into depr_runs (year, month) values ($1,$2)", [y, m]);
  return total;
}

/** Отписване (бракуване, продажба): натрупаната амортизация и остатъкът излизат от баланса. */
export async function disposeAsset(t: Tx, id: number, date: string, reason?: string) {
  const imp = (await improvementsMap(t)).get(id) ?? [];
  const a = (await t.query<{ name: string; account: string; cost: number }>("select name, account, cost from assets where id=$1", [id])).rows[0];
  const cost = a.cost + imp.reduce((s, i) => s + i.amount, 0);
  const acc = Number((await t.query<{ s: number }>("select coalesce(sum(amount),0)::int s from depr_lines where asset_id=$1", [id])).rows[0].s);
  await t.query("update assets set disposed_on=$2, dispose_reason=$3 where id=$1", [id, date, reason ?? null]);
  await post(t, date, "asset_out", id, `Отписан актив: ${a.name}${reason ? ` (${reason})` : ""}`, [["241", acc, 0], ["609", cost - acc, 0], [a.account, 0, cost]]);
}

async function seed(pg: PGlite) {
  await pg.transaction(async (t) => {
    for (const [code, name, type] of CHART) await t.query("insert into accounts values ($1,$2,$3)", [code, name, type]);
    await post(t, "2026-09-01", "opening", null, "Начални салда", [["503", 3500000, 0], ["101", 0, 500000], ["122", 0, 3000000]]);

    const party = async (name: string, eik: string, country = "BG") =>
      (await t.query<{ id: number }>("insert into parties (name, eik, vat_no, country) values ($1,$2,$3,$4) returning id", [name, eik, (country === "BG" ? "BG" : "DE") + eik, country])).rows[0].id;
    const hotel = await party("Хотел Морска звезда ЕООД", "203456781");
    const bio = await party("Био Маркет АД", "131234567");
    const cafe = await party("Кафе Лале ООД", "204567123");
    const alp = await party("Hotel Alpenblick GmbH", "811234567", "DE");
    const agro = await party("Агро Склад ЕООД", "202345678");
    const energo = await party("Енерго-Про Продажби АД", "103533691");
    const rent = await party("Наем Имоти ООД", "205678912");
    const tech = await party("Компютри Плюс ЕООД", "206789345");
    const mach = await party("Хранмаш ООД", "207891234");

    type S = [string, "out" | "in", number, string, string, string, string, number, number, string | null];
    // number, kind, party, date, due, description, category, net, vatRate, paidOn
    const inv: S[] = [
      ["0000000131", "out", bio, "2026-09-08", "2026-09-22", "Сушени ябълки, 90 кг", "products", 234000, 20, "2026-09-20"],
      ["0000000132", "out", hotel, "2026-09-18", "2026-10-02", "Ябълков сок, 600 бр.", "products", 192000, 20, "2026-10-01"],
      ["2026-2810", "in", agro, "2026-09-05", "2026-09-20", "Бутилки и капачки", "materials", 96000, 20, "2026-09-18"],
      ["0000003317", "in", tech, "2026-09-10", "2026-09-17", "Лаптоп за офиса", "asset", 120000, 20, "2026-09-12"],
      ["0000000918", "in", mach, "2026-10-07", "2026-10-21", "Машина за бутилиране", "asset", 480000, 20, "2026-10-20"],
      ["0000044980", "in", rent, "2026-09-01", "2026-09-05", "Наем на склад, септември", "rent", 150000, 20, "2026-09-04"],
      ["0000000135", "out", cafe, "2026-10-06", "2026-10-20", "Сок, 300 бр.", "products", 96000, 20, "2026-10-19"],
      ["0000000136", "out", alp, "2026-10-14", "2026-11-14", "Доставка в ЕС: сок", "products", 410000, 0, "2026-11-10"],
      ["0000000137", "out", hotel, "2026-10-22", "2026-11-05", "Ябълков сок, 800 бр.", "products", 256000, 20, "2026-11-04"],
      ["2026-3102", "in", agro, "2026-10-03", "2026-10-18", "Опаковки", "materials", 84000, 20, "2026-10-15"],
      ["0000045210", "in", rent, "2026-10-01", "2026-10-05", "Наем на склад, октомври", "rent", 150000, 20, "2026-10-03"],
      ["0081129904", "in", energo, "2026-10-15", "2026-10-30", "Ток за цеха", "utilities", 38900, 20, "2026-10-28"],
      ["0000000139", "out", alp, "2026-11-05", "2026-11-30", "Доставка в ЕС, без ДДС", "products", 520000, 0, "2026-11-20"],
      ["0000000140", "out", cafe, "2026-11-10", "2026-11-20", "Сок, 200 бутилки", "products", 86000, 20, "2026-11-19"],
      ["0000000141", "out", bio, "2026-11-18", "2026-11-25", "Сушени ябълки, 120 кг", "products", 312000, 20, null],
      ["0000000142", "out", hotel, "2026-11-24", "2026-12-08", "Доставка на ябълков сок", "products", 450000, 20, null],
      ["0000045512", "in", rent, "2026-11-01", "2026-11-05", "Наем на склад, ноември", "rent", 150000, 20, "2026-11-04"],
      ["0081234511", "in", energo, "2026-11-15", "2026-11-30", "Ток за цеха", "utilities", 41250, 20, null],
      ["2026-3381", "in", agro, "2026-11-20", "2026-12-05", "Опаковки и бутилки", "materials", 128000, 20, null],
    ];
    for (const [number, kind, partyId, date, due, description, category, net, vatRate, paid] of inv) {
      const id = await createInvoice(t, { kind, number, partyId, date, due, description, category, net, vatRate });
      if (paid) {
        const total = net + Math.round((net * vatRate) / 100);
        await createPayment(t, { date: paid, direction: kind === "out" ? "in" : "out", amount: total, description: `${kind === "out" ? "Плащане от клиент" : "Плащане към доставчик"}, ф-ра ${number}`, invoiceId: id });
      }
    }
    await createPayment(t, { date: "2026-11-12", direction: "out", amount: 4500, description: "Банкова такса за поддръжка", counterAccount: "602" });
    // каса: теглене от банката и дребни разходи в брой
    await createPayment(t, { date: "2026-11-02", direction: "out", amount: 50000, description: "Теглене в брой за касата", counterAccount: "501" });
    await createPayment(t, { date: "2026-11-09", direction: "out", amount: 8540, description: "Гориво за бус (касова бележка)", counterAccount: "601", moneyAccount: "501" });
    await createPayment(t, { date: "2026-11-16", direction: "out", amount: 2350, description: "Канцеларски материали", counterAccount: "609", moneyAccount: "501" });
    // дълготрайни активи от фактурите и амортизация за октомври
    const fromInv = async (num: string) => (await t.query<{ id: number; date: string; net: number }>("select id, date::text, net from invoices where number=$1", [num])).rows[0];
    const lap = await fromInv("0000003317"), mac = await fromInv("0000000918");
    await createAsset(t, { name: "Лаптоп Lenovo за офиса", category: "computers", acquiredOn: lap.date, cost: lap.net, years: 3, inventoryNo: "ДМА-001", invoiceId: lap.id });
    await createAsset(t, { name: "Машина за бутилиране", category: "machines", acquiredOn: mac.date, cost: mac.net, years: 10, inventoryNo: "ДМА-002", invoiceId: mac.id });
    await runDepreciation(t, 2026, 10);
    // склад: ябълки, бутилки и капачки -> сок и сушени ябълки
    {
      const { createMove } = await import("./stock-core");
      const item = async (code: string, name: string, unit: string, type: string, price: number, min = 0) =>
        (await t.query<{ id: number }>("insert into stock_items (code, name, unit, type, price, min_qty) values ($1,$2,$3,$4,$5,$6) returning id", [code, name, unit, type, price, min])).rows[0].id;
      const juice = await item("0001", "Ябълков сок 1 л", "бр.", "product", 430), dried = await item("0002", "Сушени ябълки", "кг", "product", 2600, 20);
      const apples = await item("0101", "Ябълки", "кг", "material", 0, 500), bottles = await item("0102", "Бутилки 1 л", "бр.", "material", 0, 1500), caps = await item("0103", "Капачки", "бр.", "material", 0, 1500);
      const wh = (await t.query<{ id: number }>("select id from warehouses order by id limit 1")).rows[0].id;
      const invId = async (num: string) => (await t.query<{ id: number }>("select id from invoices where number=$1", [num])).rows[0]?.id ?? null;
      await createMove(t, { date: "2026-11-02", type: "receipt", warehouseId: wh, source: "401", note: "Ябълки от овощна градина, фактурата идва по-късно", lines: [{ itemId: apples, qty: 3000, unitCost: 35 }] });
      await createMove(t, { date: "2026-11-17", type: "production", warehouseId: wh, note: "Сушене", lines: [{ itemId: apples, qty: 1200 }], output: { itemId: dried, qty: 150 } });
      await createMove(t, { date: "2026-11-18", type: "sale", warehouseId: wh, invoiceId: await invId("0000000141"), lines: [{ itemId: dried, qty: 120 }] });
      await createMove(t, { date: "2026-11-20", type: "receipt", warehouseId: wh, invoiceId: await invId("2026-3381"), lines: [{ itemId: bottles, qty: 2000, unitCost: 45 }, { itemId: caps, qty: 2000, unitCost: 19 }] });
      await createMove(t, { date: "2026-11-21", type: "production", warehouseId: wh, note: "Бутилиране", lines: [{ itemId: apples, qty: 1500 }, { itemId: bottles, qty: 1000 }, { itemId: caps, qty: 1000 }], output: { itemId: juice, qty: 1000 } });
      await createMove(t, { date: "2026-11-24", type: "sale", warehouseId: wh, invoiceId: await invId("0000000142"), lines: [{ itemId: juice, qty: 800 }] });
    }
    // ДДС за септември и октомври: приключен и платен до 14-о число
    for (const [y, mo, payDay] of [[2026, 9, "2026-10-13"], [2026, 10, "2026-11-13"]] as const) {
      const due = await closeVat(t, y, mo);
      if (due > 0) await createPayment(t, { date: payDay, direction: "out", amount: due, description: `ДДС за ${String(mo).padStart(2, "0")}.${y} (НАП)`, counterAccount: "4539", vatPeriod: [y, mo] });
    }

    const emp = async (name: string, egn: string, role: string, start: string, gross: number) =>
      (await t.query<{ id: number }>("insert into employees (name, egn, role, start_date, gross) values ($1,$2,$3,$4,$5) returning id", [name, egn, role, start, gross])).rows[0].id;
    const m = await emp("Мария Иванова", "8507154438", "Управител производство", "2023-03-01", 260000);
    await emp("Петър Димитров", "9011203325", "Шофьор-доставчик", "2024-06-15", 165000);
    const e = await emp("Елена Стоянова", "9302081190", "Технолог", "2025-01-10", 210000);
    await emp("Георги Николов", "9204121234", "Работник в цеха", "2026-12-01", 125000);
    await t.query("update employees set notified_at = start_date - 1 where start_date <= '2026-11-27'");
    await t.query("insert into leaves (employee_id, kind, date_from, date_to, note, sheet_no, sick_reason) values ($1,'sick','2026-11-24','2026-11-26','Е-болничен от НОИ','Е20263318807','общо заболяване')", [m]);
    // стаж преди постъпване (за класа) и бонус за ноември
    await t.query("update employees set prior_months=$2 where id=$1", [m, 126]);
    await t.query("update employees set prior_months=$2 where id=$1", [e, 40]);
    await t.query("update employees set iban=$2 where id=$1", [m, "BG18RZBB91550123456789"]);
    await t.query("update employees set iban=$2 where id=$1", [e, "BG20UNCR70001523456781"]);
    await t.query("update employees set iban='BG67STSA93000023456782' where name='Петър Димитров'");
    await t.query("insert into pay_items (employee_id, year, month, kind, amount, note) values ($1,2026,11,'bonus',15000,'Премия за изпълнен план')", [e]);
    const civ = (await t.query<{ id: number }>("insert into civil_contracts (name, egn, description, date, amount, insured) values ('Иван Петков','7803124455','Ремонт на хладилната камера','2026-11-18',60000,true) returning id")).rows[0].id;
    await postCivil(t, civ);
    await t.query("insert into leaves (employee_id, kind, date_from, date_to, note) values ($1,'paid','2026-08-10','2026-08-21','Лятна почивка')", [m]);
    await t.query("insert into leaves (employee_id, kind, date_from, date_to, note) values ($1,'paid','2026-11-23','2026-11-27','')", [e]);

    // Заплати за септември и октомври вече одобрени и платени
    for (const [mo, payDay] of [[9, "2026-10-28"], [10, "2026-11-27"]] as const) {
      await postPayroll(t, 2026, mo, payDay);
    }
  });
}

export async function postPayroll(t: Tx, year: number, month: number, payDay?: string) {
  const { emps, leaves: lv, items, opts } = await loadPayrollInputs(t, year, month);
  const lines = computeMonth(emps, lv, year, month, items, opts);
  // запазена ведомост: след одобряване отчетите и файловете за НАП четат оттук, а не изчисляват наново
  await saveSnapshot(t, year, month, lines);
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const S = (k: keyof MonthLine) => lines.reduce((s, l) => s + (l[k] as number), 0);
  const gross = S("gross"), sick = S("sickEmployer"), doo = S("empDoo"), zo = S("empZo"), dzpo = S("empDzpo"), tax = S("tax"), ded = S("deductions");
  const erDoo = S("erDoo") + S("erTzpb"), erZo = S("erZo"), erDzpo = S("erDzpo");
  const label = `${String(month).padStart(2, "0")}.${year}`;
  const id = year * 100 + month;
  await post(t, last, "payroll", id, `Начислени заплати ${label}`, [["604", gross + sick, 0], ["421", 0, gross + sick]]);
  await post(t, last, "payroll", id, `Удръжки от заплати ${label}`, [["421", doo + zo + dzpo + tax, 0], ["4611", 0, doo], ["4612", 0, zo], ["4613", 0, dzpo], ["4542", 0, tax]]);
  await post(t, last, "payroll", id, `Осигуровки за сметка на работодателя ${label}`, [["605", erDoo + erZo + erDzpo, 0], ["4611", 0, erDoo], ["4612", 0, erZo], ["4613", 0, erDzpo]]);
  if (ded) await post(t, last, "payroll", id, `Удръжки в полза на трети лица ${label}`, [["421", ded, 0], ["498", 0, ded]]);
  // ваучери и други придобивки в натура: не се превеждат по сметка, уреждат се с доставчика
  const inKind = S("inKind");
  if (inKind) await post(t, last, "payroll", id, `Дадени в натура (ваучери и др.) ${label}`, [["421", inKind, 0], ["498", 0, inKind]]);
  await t.query("insert into payroll_runs (year, month, approved_at) values ($1,$2, now()) on conflict (year, month) do update set approved_at = now()", [year, month]);
  if (payDay) await payPayroll(t, year, month, payDay);
}

/** Приключва ДДС за месеца: 4532 и 4531 се нулират, разликата отива в 4539. Връща сумата за внасяне (или отрицателна за възстановяване). */
export async function closeVat(t: Tx, year: number, month: number, opts: { lock?: boolean } = {}): Promise<number> {
  // Сумите са от справка-декларацията: отчитат касовата отчетност, вноса и частичния кредит.
  const { vatMonthQ } = await import("./vat");
  const vm = await vatMonthQ(t, year, month, "9999-12-31");
  const sales = vm.decl["01-20"], purchases = vm.purchaseVatFull, credit = vm.decl["01-40"];
  const lost = purchases - credit; // ДДС без право на кредит (частичен кредит, годишна корекция) -> разход
  const due = sales - credit;
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const label = `${String(month).padStart(2, "0")}.${year}`;
  await post(t, last, "vat_close", year * 100 + month, `Приключване на ДДС за ${label}`,
    [["4532", sales, 0], ["4531", 0, purchases], ...(lost ? [["609", lost > 0 ? lost : 0, lost < 0 ? -lost : 0] as [string, number, number]] : []), ["4539", due < 0 ? -due : 0, due > 0 ? due : 0]]);
  await t.query("insert into vat_periods (year, month) values ($1,$2)", [year, month]);
  const { recordFiling } = await import("./vat-filings");
  await recordFiling(t, year, month, { decl: vm.decl, sales: vm.sales.length, purchases: vm.purchases.length }, !!opts.lock);
  return due;
}

/** Изплащане на заплатите за месеца: нетните суми към служителите и данъци/осигуровки към НАП, по одобрените записи. */
export async function payPayroll(t: Tx, year: number, month: number, payDay: string) {
  const { rows } = await t.query<{ account: string; s: number }>(`
    select l.account, sum(l.credit - l.debit)::int s from journal j join journal_lines l on l.entry_id=j.id
    where j.doc_type='payroll' and j.doc_id=$1 group by l.account`, [year * 100 + month]);
  const a = (code: string) => rows.find((r) => r.account === code)?.s ?? 0;
  const label = `${String(month).padStart(2, "0")}.${year}`;
  // изплатените аванси намаляват сумата за превод
  const adv = Number((await t.query<{ s: number }>("select coalesce(sum(amount),0)::int s from payments where counter_account='421' and description like $1", [`Аванс за ${label}%`])).rows[0].s);
  const net = a("421") - adv, doo = a("4611"), zo = a("4612"), dzpo = a("4613"), tax = a("4542");
  if (net > 0) await createPayment(t, { date: payDay, direction: "out", amount: net, description: `Заплати за ${label}`, counterAccount: "421" });
  const toState = doo + zo + dzpo + tax;
  if (toState > 0) {
    const pid = (await t.query<{ id: number }>("insert into payments (date, direction, amount, description, counter_account) values ($1,'out',$2,$3,'46x') returning id", [payDay, toState, `Данъци и осигуровки за ${label} (НАП)`])).rows[0].id;
    await post(t, payDay, "payment", pid, `Данъци и осигуровки за ${label}`, [["4611", doo, 0], ["4612", zo, 0], ["4613", dzpo, 0], ["4542", tax, 0], ["503", 0, toState]]);
  }
  await t.query("update payroll_runs set paid_on=$3 where year=$1 and month=$2", [year, month, payDay]);
}
