import "server-only";
// Инструменти за счетоводителя: сверки с контрагенти и банка, проверки на ведомостта, търсене за масови корекции.
import type { PGlite } from "@electric-sql/pglite";
import { db } from "./db";
import { ensureBanking } from "./banking";
import { balanceIssues, negativeDays, type BalIssue } from "./acc-core";

type Q = Pick<PGlite, "query" | "exec">;

const DDL = `
alter table journal add column if not exists reverses_id int;
create table if not exists bank_recons (id serial primary key, account text not null, date date not null, statement int not null, ledger int not null,
  note text not null default '', "user" text not null default '', created_at timestamptz not null default now());
create table if not exists party_confirms (id serial primary key, party_id int not null, as_of date not null, receivable int not null default 0, payable int not null default 0,
  sent_on date, answer text check (answer in ('agree','disagree')), their_amount int, note text not null default '', created_at timestamptz not null default now());
`;
const ready = new WeakSet<object>();
export async function ensureAccTools(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(DDL);
  ready.add(pg);
}

/**
 * Контрагентът на всеки ред по 411 и 401: от записа, от фактурата, от фактурата на плащането,
 * от прихващането (411 към продажбата, 401 към покупката) или от лихвата по фактура.
 */
const PARTY_OF_LINE = `coalesce(j.party_id, case j.doc_type
  when 'invoice' then (select i.party_id from invoices i where i.id=j.doc_id)
  when 'payment' then (select i.party_id from payments p join invoices i on i.id=p.invoice_id where p.id=j.doc_id)
  when 'interest' then (select i.party_id from interest_charges c join invoices i on i.id=c.invoice_id where c.id=j.doc_id)
  when 'offset' then (select i.party_id from offsets o join invoices i on i.id = case when l.account like '411%' then o.out_invoice_id else o.in_invoice_id end where o.id=j.doc_id)
  end)`;

/** Контрагентът на запис (за сторно): един и същ за всички редове или null. */
export async function entryParty(t: Pick<PGlite, "query">, entryId: number): Promise<number | null> {
  const { rows } = await t.query<{ p: number | null }>(`select distinct ${PARTY_OF_LINE} p from journal_lines l join journal j on j.id=l.entry_id where j.id=$1`, [entryId]);
  const ids = rows.map((r) => r.p).filter((p): p is number => p != null);
  return ids.length === 1 ? ids[0] : null;
}

export type PartyRecon = {
  id: number; name: string; eik: string | null;
  docRec: number; ledRec: number; docPay: number; ledPay: number;
  confirm: { id: number; as_of: string; sent_on: string | null; answer: "agree" | "disagree" | null; their_amount: number | null; note: string } | null;
};

/** Сверка по контрагенти: остатъци по документите (фактури − плащания − прихващания + лихви) срещу салдата по 411 и 401. */
export async function partyRecon(asOf: string) {
  const pg = await db();
  await ensureBanking(pg);
  await ensureAccTools(pg);
  const { rows: docs } = await pg.query<{ party_id: number; kind: "out" | "in"; s: number }>(`
    select i.party_id, i.kind, sum((i.net+i.vat)
      - coalesce((select sum(amount) from payments pm where pm.invoice_id=i.id and pm.date <= $1),0)
      - coalesce((select sum(o.amount) from offsets o where (o.out_invoice_id=i.id or o.in_invoice_id=i.id) and o.date <= $1),0)
      + case when i.kind='out' then coalesce((select sum(c.amount) from interest_charges c where c.invoice_id=i.id and c.date <= $1),0) else 0 end)::int s
    from invoices i where i.date <= $1 and i.annulled_at is null group by 1, 2`, [asOf]);
  const { rows: led } = await pg.query<{ party_id: number | null; acc: "411" | "401"; s: number }>(`
    select ${PARTY_OF_LINE} party_id, case when l.account like '411%' then '411' else '401' end acc, sum(l.debit - l.credit)::int s
    from journal_lines l join journal j on j.id=l.entry_id
    where (l.account like '411%' or l.account like '401%') and j.date <= $1 group by 1, 2`, [asOf]);
  const { rows: parties } = await pg.query<{ id: number; name: string; eik: string | null }>("select id, name, eik from parties order by name");
  const { rows: conf } = await pg.query<NonNullable<PartyRecon["confirm"]> & { party_id: number }>(
    "select distinct on (party_id) id, party_id, as_of::text, sent_on::text, answer, their_amount, note from party_confirms order by party_id, as_of desc, id desc");
  const g = (pid: number, k: "out" | "in") => docs.find((d) => d.party_id === pid && d.kind === k)?.s ?? 0;
  const l = (pid: number | null, a: "411" | "401") => led.find((d) => d.party_id === pid && d.acc === a)?.s ?? 0;
  const list: PartyRecon[] = parties.map((p) => ({
    ...p, docRec: g(p.id, "out"), ledRec: l(p.id, "411"), docPay: g(p.id, "in"), ledPay: -l(p.id, "401"),
    confirm: conf.find((c) => c.party_id === p.id) ?? null,
  })).filter((r) => r.docRec || r.ledRec || r.docPay || r.ledPay || r.confirm);
  return { list, noParty: { rec: l(null, "411"), pay: -l(null, "401") } };
}

/** Редовете по 411/401 на един контрагент (за търсене на разлика). */
export async function partyLedgerLines(partyId: number, asOf: string) {
  const pg = await db();
  await ensureBanking(pg);
  return (await pg.query<{ entry_id: number; date: string; doc_type: string; doc_id: number | null; description: string; account: string; debit: number; credit: number }>(`
    select j.id entry_id, j.date::text, j.doc_type, j.doc_id, j.description, l.account, l.debit, l.credit
    from journal_lines l join journal j on j.id=l.entry_id
    where (l.account like '411%' or l.account like '401%') and j.date <= $2 and ${PARTY_OF_LINE} = $1 order by j.date, j.id`, [partyId, asOf])).rows;
}

/** Редовете по 411/401 без контрагент (ръчни записи, аванси без фактура, преоценки). */
export async function unassignedPartyLines(asOf: string) {
  const pg = await db();
  await ensureBanking(pg);
  return (await pg.query<{ entry_id: number; date: string; doc_type: string; doc_id: number | null; description: string; account: string; debit: number; credit: number }>(`
    select j.id entry_id, j.date::text, j.doc_type, j.doc_id, j.description, l.account, l.debit, l.credit
    from journal_lines l join journal j on j.id=l.entry_id
    where (l.account like '411%' or l.account like '401%') and j.date <= $1 and ${PARTY_OF_LINE} is null order by j.date, j.id limit 300`, [asOf])).rows;
}

export type BankRecon = { id: number; account: string; date: string; statement: number; ledger: number; note: string; user: string; created_at: string };

/** Сверка на банка и каса: салдото по сметката към дата и записаните сверки. */
export async function moneyAccounts(asOf: string) {
  const pg = await db();
  await ensureBanking(pg);
  await ensureAccTools(pg);
  const { rows } = await pg.query<{ code: string; name: string; iban: string; currency: string; balance: number }>(`
    select a.code, coalesce(b.name, a.name) name, coalesce(b.iban, '') iban, coalesce(b.currency, 'EUR') currency,
      coalesce((select sum(l.debit-l.credit) from journal_lines l join journal j on j.id=l.entry_id where l.account=a.code and j.date <= $1),0)::int balance
    from accounts a left join bank_accounts b on b.code=a.code
    where (a.code like '501%' or a.code like '503%' or a.code like '504%')
      and (b.active is not false) and (a.code in (select code from bank_accounts) or a.code like '501%' or exists (select 1 from journal_lines l where l.account=a.code))
    order by a.code`, [asOf]);
  const recons = (await pg.query<BankRecon>(`select id, account, date::text, statement, ledger, note, "user", created_at::text from bank_recons order by date desc, id desc limit 200`)).rows;
  return rows.map((r) => ({ ...r, recons: recons.filter((x) => x.account === r.code) }));
}

/** Движенията по парична сметка за последните дни до датата (за търсене на разлика). */
export async function recentMoves(account: string, asOf: string, days = 31) {
  const pg = await db();
  return (await pg.query<{ entry_id: number; date: string; doc_type: string; doc_id: number | null; description: string; debit: number; credit: number }>(`
    select j.id entry_id, j.date::text, j.doc_type, j.doc_id, j.description, l.debit, l.credit
    from journal_lines l join journal j on j.id=l.entry_id
    where l.account=$1 and j.date <= $2 and j.date > ($2::date - $3::int) order by j.date desc, j.id desc limit 200`, [account, asOf, days])).rows;
}

// ---------------- Проверки ----------------

export type Check = { key: string; title: string; level: "ok" | "info" | "warn" | "err"; text: string; items?: { label: string; href?: string; amount?: number }[]; href?: string; fix?: string };
const eur = (c: number) => new Intl.NumberFormat("bg-BG", { style: "currency", currency: "EUR" }).format(c / 100);
const dmy = (d: string) => d.split("-").reverse().join(".");

/** Всички проверки на счетоводството за периода. */
export async function runChecks(from: string, to: string): Promise<Check[]> {
  const pg = await db();
  await ensureBanking(pg);
  await ensureAccTools(pg);
  const out: Check[] = [];

  // 1. Неравни записи
  const unbal = (await pg.query<{ id: number; date: string; description: string; d: number; c: number }>(`
    select j.id, j.date::text, j.description, sum(l.debit)::int d, sum(l.credit)::int c from journal j join journal_lines l on l.entry_id=j.id
    where j.date between $1 and $2 group by 1,2,3 having sum(l.debit) <> sum(l.credit) order by 2 limit 50`, [from, to])).rows;
  const empty = (await pg.query<{ id: number; date: string; description: string }>(`
    select j.id, j.date::text, j.description from journal j where j.date between $1 and $2 and not exists (select 1 from journal_lines l where l.entry_id=j.id) limit 50`, [from, to])).rows;
  out.push({
    key: "balance", title: "Всеки запис балансира (дебит = кредит)", level: unbal.length ? "err" : empty.length ? "warn" : "ok",
    text: unbal.length ? `${unbal.length} записа не балансират. Оборотната ведомост няма да излезе.` : empty.length ? `${empty.length} записа нямат нито един ред.` : "Всички записи за периода са с равни суми по дебит и кредит.",
    items: [...unbal.map((u) => ({ label: `№ ${u.id} от ${dmy(u.date)}: ${u.description} (Дт ${eur(u.d)} / Кт ${eur(u.c)})`, href: `/ledger/entry/${u.id}` })),
      ...empty.map((u) => ({ label: `№ ${u.id} от ${dmy(u.date)}: ${u.description} (празен)`, href: `/ledger/entry/${u.id}` }))],
  });

  // 2. Салда от неправилната страна към края на периода
  const bal = (await pg.query<{ code: string; name: string; balance: number }>(`
    select a.code, a.name, coalesce(sum(l.debit-l.credit),0)::int balance from accounts a
    join journal_lines l on l.account=a.code join journal j on j.id=l.entry_id where j.date <= $1 group by 1,2 order by 1`, [to])).rows;
  const issues: BalIssue[] = balanceIssues(bal);
  const worst = issues.some((i) => i.level === "err") ? "err" : issues.some((i) => i.level === "warn") ? "warn" : issues.length ? "info" : "ok";
  out.push({
    key: "sides", title: `Салдата са от правилната страна към ${dmy(to)}`, level: worst,
    text: issues.length ? "Някои сметки имат необичайно салдо. Не винаги е грешка, но си струва да се провери." : "Касата, банките, активите, клиентите, доставчиците и заплатите са с обичайни салда.",
    items: issues.map((i) => ({ label: `${i.code} ${i.name}: ${i.balance > 0 ? "Дт" : "Кт"} ${eur(Math.abs(i.balance))}. ${i.text}`, href: `/ledger/account/${encodeURIComponent(i.code)}?from=${from}&to=${to}`, amount: i.balance })),
  });

  // 3. Касата на минус в някой ден
  const cashAccs = bal.filter((b) => b.code.startsWith("501")).map((b) => b.code);
  const cashItems: { label: string; href: string }[] = [];
  for (const acc of cashAccs.length ? cashAccs : []) {
    const open = Number((await pg.query<{ s: number }>("select coalesce(sum(l.debit-l.credit),0)::int s from journal_lines l join journal j on j.id=l.entry_id where l.account=$1 and j.date < $2", [acc, from])).rows[0].s);
    const moves = (await pg.query<{ date: string; amount: number }>("select j.date::text date, (l.debit-l.credit)::int amount from journal_lines l join journal j on j.id=l.entry_id where l.account=$1 and j.date between $2 and $3", [acc, from, to])).rows;
    for (const d of negativeDays(open, moves).slice(0, 20)) cashItems.push({ label: `${acc}: на ${dmy(d.date)} касата е ${eur(d.balance)}`, href: `/ledger/account/${acc}?from=${d.date}&to=${d.date}` });
  }
  out.push({
    key: "cash", title: "Касата не е на минус в нито един ден", level: cashItems.length ? "err" : "ok",
    text: cashItems.length ? "В тези дни по касата има повече плащания, отколкото пари. Обикновено липсва приходен ордер (внасяне от собственика, теглене от банката) или датата е грешна." : "Наличността в касата е положителна всеки ден.",
    items: cashItems,
  });

  // 4. ДДС: оборотите по 4531 и 4532 срещу дневниците, по месеци
  const { vatMonthQ } = await import("./vat");
  const months: [number, number][] = [];
  for (let d = new Date(from.slice(0, 7) + "-01T00:00:00Z"); d.toISOString().slice(0, 10) <= to; d.setUTCMonth(d.getUTCMonth() + 1)) months.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
  const vatReg = (await pg.query<{ v: boolean }>("select vat_registered v from settings where id=1")).rows[0]?.v;
  if (vatReg) {
    const vatItems: { label: string; href: string }[] = [];
    for (const [y, m] of months.slice(-24)) {
      const f = `${y}-${String(m).padStart(2, "0")}-01`, l = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const t = (await pg.query<{ out: number; inp: number }>(`select coalesce(sum(case when l.account='4532' then l.credit-l.debit end),0)::int out, coalesce(sum(case when l.account='4531' then l.debit-l.credit end),0)::int inp
        from journal_lines l join journal j on j.id=l.entry_id where j.date between $1 and $2 and j.doc_type<>'vat_close'`, [f, l])).rows[0];
      if (!t.out && !t.inp) continue;
      const vm = await vatMonthQ(pg, y, m, "9999-12-31");
      const ym = `${y}-${String(m).padStart(2, "0")}`;
      if (t.out !== vm.decl["01-20"]) vatItems.push({ label: `${ym}: начислен ДДС по 4532 ${eur(t.out)}, по дневника за продажби ${eur(vm.decl["01-20"])} (разлика ${eur(t.out - vm.decl["01-20"])})`, href: `/ledger/account/4532?from=${f}&to=${l}` });
      if (t.inp !== vm.purchaseVatFull && !vm.cashRegime) vatItems.push({ label: `${ym}: ДДС по 4531 ${eur(t.inp)}, по дневника за покупки ${eur(vm.purchaseVatFull)} (разлика ${eur(t.inp - vm.purchaseVatFull)})`, href: `/ledger/account/4531?from=${f}&to=${l}` });
    }
    const left = (await pg.query<{ y: number; m: number; s: number }>(`
      select v.year y, v.month m, coalesce((select sum(l.debit-l.credit) from journal_lines l join journal j on j.id=l.entry_id
        where l.account in ('4531','4532') and j.date <= (make_date(v.year, v.month, 1) + interval '1 month - 1 day')::date),0)::int s
      from vat_periods v where make_date(v.year, v.month, 1) between $1::date - interval '1 year' and $2 order by 1, 2`, [from, to])).rows.filter((r) => r.s);
    for (const r of left) vatItems.push({ label: `${String(r.m).padStart(2, "0")}.${r.y} е приключен, но 4531/4532 не са нулирани (остатък ${eur(r.s)}). Има запис по 453 след приключването.`, href: `/ledger/account/4532?from=${r.y}-${String(r.m).padStart(2, "0")}-01` });
    out.push({
      key: "vat", title: "Сметки 4531 и 4532 отговарят на дневниците по ДДС", level: vatItems.length ? "warn" : "ok",
      text: vatItems.length ? "Сумите по сметките за ДДС се различават от дневниците. Обикновено причината е ръчен запис по 453 или фактура, променена след приключването." : "Начисленият ДДС и данъчният кредит в счетоводството съвпадат с дневниците.",
      items: vatItems, href: "/vat",
    });
  }

  // 5. Документи без счетоводен запис
  const noInv = (await pg.query<{ id: number; number: string; kind: string; date: string }>(`
    select i.id, i.number, i.kind, i.date::text from invoices i where i.annulled_at is null and i.date between $1 and $2 and (i.net+i.vat+i.rc_vat) <> 0
      and not exists (select 1 from journal j where j.doc_type='invoice' and j.doc_id=i.id) order by i.date limit 50`, [from, to])).rows;
  const noPay = (await pg.query<{ id: number; date: string; description: string; amount: number }>(`
    select p.id, p.date::text, p.description, p.amount from payments p where p.date between $1 and $2 and p.amount <> 0
      and not exists (select 1 from journal j where j.doc_type='payment' and j.doc_id=p.id) order by p.date limit 50`, [from, to])).rows;
  out.push({
    key: "docs", title: "Всеки документ е осчетоводен", level: noInv.length || noPay.length ? "err" : "ok",
    text: noInv.length || noPay.length ? "Тези документи са в програмата, но нямат запис в счетоводството. Отворете ги и ги запазете отново." : "Всички фактури и плащания за периода имат счетоводни записи.",
    items: [...noInv.map((i) => ({ label: `Фактура ${i.number} от ${dmy(i.date)} (${i.kind === "out" ? "продажба" : "покупка"})`, href: `/invoices/${i.id}` })),
      ...noPay.map((p) => ({ label: `Плащане от ${dmy(p.date)}: ${p.description} ${eur(p.amount)}`, href: `/bank/${p.id}` }))],
  });

  // 6. Записи без документ и сторно без оригинал
  const orphan = (await pg.query<{ id: number; date: string; doc_type: string; description: string }>(`
    select j.id, j.date::text, j.doc_type, j.description from journal j where j.date between $1 and $2 and (
      (j.doc_type='invoice' and not exists (select 1 from invoices i where i.id=j.doc_id)) or
      (j.doc_type='payment' and not exists (select 1 from payments p where p.id=j.doc_id)) or
      (j.doc_type='storno' and not exists (select 1 from journal o where o.id=j.reverses_id))) order by j.date limit 50`, [from, to])).rows;
  out.push({
    key: "orphans", title: "Няма записи без документ", level: orphan.length ? "warn" : "ok",
    text: orphan.length ? "Тези записи сочат към изтрит документ или сторниран запис, който вече го няма. Проверете ги и ги изтрийте или коригирайте." : "Всеки автоматичен запис има своя документ.",
    items: orphan.map((o) => ({ label: `№ ${o.id} от ${dmy(o.date)}: ${o.description}`, href: `/ledger/entry/${o.id}` })),
  });

  // 7. Сверка с контрагентите
  const pr = await partyRecon(to);
  const diffs = pr.list.filter((r) => r.docRec !== r.ledRec || r.docPay !== r.ledPay);
  const np = pr.noParty.rec || pr.noParty.pay;
  out.push({
    key: "parties", title: "Документите на клиентите и доставчиците съвпадат с 411 и 401", level: diffs.length ? "warn" : np ? "info" : "ok",
    text: diffs.length ? `${diffs.length} контрагента са с разлика между неплатените фактури и салдото в счетоводството.` : np ? `Всички контрагенти съвпадат. Има суми по 411/401 без контрагент (${eur(pr.noParty.rec)} / ${eur(pr.noParty.pay)}): аванси или ръчни записи.` : "Неплатените фактури съвпадат със салдата по 411 и 401.",
    items: diffs.slice(0, 30).map((r) => ({ label: `${r.name}: ${r.docRec !== r.ledRec ? `вземане по документи ${eur(r.docRec)}, по 411 ${eur(r.ledRec)}` : ""}${r.docRec !== r.ledRec && r.docPay !== r.ledPay ? "; " : ""}${r.docPay !== r.ledPay ? `задължение по документи ${eur(r.docPay)}, по 401 ${eur(r.ledPay)}` : ""}`, href: `/ledger/recon?tab=parties&asof=${to}&p=${r.id}` })),
    href: `/ledger/recon?tab=parties&asof=${to}`,
  });

  // 8. Банкови сверки
  const ma = await moneyAccounts(to);
  const bankItems = ma.filter((a) => !a.code.startsWith("501")).map((a) => {
    const last = a.recons[0];
    return !last ? { label: `${a.code} ${a.name}: няма нито една сверка с извлечение`, href: `/ledger/recon?tab=bank&acc=${a.code}` }
      : last.statement !== last.ledger ? { label: `${a.code} ${a.name}: при последната сверка (${dmy(last.date)}) има разлика ${eur(last.ledger - last.statement)}`, href: `/ledger/recon?tab=bank&acc=${a.code}` }
      : last.date < to.slice(0, 8) + "01" ? { label: `${a.code} ${a.name}: последна сверка ${dmy(last.date)}, сверете и края на периода`, href: `/ledger/recon?tab=bank&acc=${a.code}` } : null;
  }).filter((x): x is { label: string; href: string } => !!x);
  out.push({
    key: "bank", title: "Банковите сметки са сверени с извлеченията", level: bankItems.some((i) => i.label.includes("разлика")) ? "warn" : bankItems.length ? "info" : "ok",
    text: bankItems.length ? "Сравнете салдото в програмата със салдото в извлечението от банката." : "Последните сверки съвпадат с банката.",
    items: bankItems, href: `/ledger/recon?tab=bank&asof=${to}`,
  });

  // 9. Приходи и разходи, неприключени за минали години
  const y = Number(to.slice(0, 4));
  const closedYears = (await pg.query<{ y: number }>("select distinct extract(year from date)::int y from journal where doc_type='yearclose'")).rows.map((r) => r.y);
  const yItems: { label: string; href: string }[] = [];
  for (const cy of closedYears.filter((c) => c < y + 1)) {
    const r = (await pg.query<{ s: number; n: number }>(`select coalesce(sum(abs(s)),0)::int s, count(*)::int n from (select l.account, sum(l.debit-l.credit) s from journal_lines l join journal j on j.id=l.entry_id
      where (l.account like '6%' or l.account like '7%') and j.date between make_date($1,1,1) and make_date($1,12,31) group by 1 having sum(l.debit-l.credit)<>0) x`, [cy])).rows[0];
    if (r.n) yItems.push({ label: `${cy} г. е приключена, но ${r.n} сметки от клас 6 и 7 имат салдо (${eur(r.s)}). Има запис след приключването.`, href: `/yearend?y=${cy}` });
  }
  out.push({
    key: "yearclose", title: "Приключените години са без остатък по приходи и разходи", level: yItems.length ? "warn" : "ok",
    text: yItems.length ? "След годишното приключване сметките от клас 6 и 7 трябва да са нулеви." : closedYears.length ? "Приключените години са чисти." : "Още няма приключена година.",
    items: yItems,
  });

  return out;
}

// ---------------- Масови корекции ----------------

export type BulkFilter = { from: string; to: string; account: string; sub: boolean; doc: string; q: string };
export type BulkLine = { line_id: number; entry_id: number; date: string; doc_type: string; doc_id: number | null; description: string; account: string; debit: number; credit: number; reversed: boolean };

/** Редовете, които отговарят на филтъра (максимум 1000). */
export async function bulkFind(f: BulkFilter, t?: Pick<PGlite, "query">): Promise<BulkLine[]> {
  const pg = t ?? (await db());
  if (!f.account && !f.q && !f.doc) return [];
  const args: unknown[] = [f.from, f.to];
  const w = ["j.date between $1 and $2"];
  if (f.account) { args.push(f.sub ? f.account + "%" : f.account); w.push(`l.account ${f.sub ? "like" : "="} $${args.length}`); }
  if (f.doc) { args.push(f.doc); w.push(`j.doc_type = $${args.length}`); }
  if (f.q) { args.push(`%${f.q}%`); w.push(`(j.description ilike $${args.length} or coalesce(j.doc_no,'') ilike $${args.length})`); }
  return (await pg.query<BulkLine>(`
    select l.id line_id, j.id entry_id, j.date::text, j.doc_type, j.doc_id, j.description, l.account, l.debit, l.credit,
      exists (select 1 from journal r where r.reverses_id=j.id) reversed
    from journal_lines l join journal j on j.id=l.entry_id where ${w.join(" and ")} order by j.date, j.id, l.id limit 1000`, args)).rows;
}

/** Видовете записи, при които редът може да се промени направо (няма документ, който да го осчетоводи наново). */
export const EDITABLE_TYPES = ["manual", "storno", "opening"];
