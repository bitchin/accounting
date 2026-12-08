import "server-only";
// Засичане наново на вече записаните банкови плащания без фактура (общо за бутона и за повторното качване).
import { createPayment, lockedUntil, postPayment, unpost, type Tx } from "./db";
import { matchLines, type MInvoice } from "./match-core";
import { refreshFiscalFor } from "./fiscal-db";

type Row = { id: number; date: string; direction: "in" | "out"; amount: number; description: string; invoice_id: number | null; money_account: string; stmt_key: string | null };
export type RematchCounts = { payments: number; linked: number; pos: number; check: number; note?: string };

/** Фактурата на платформата е удържана от превода ѝ: Дт 401 / Кт 4982 (плащане без банка). */
export async function deductPlatformInvoice(t: Tx, invoiceId: number, amount: number, date: string) {
  const i = (await t.query<{ number: string; name: string }>("select i.number, p.name from invoices i join parties p on p.id=i.party_id where i.id=$1", [invoiceId])).rows[0];
  const id = await createPayment(t, { date, direction: "out", amount, description: `Удържана от превода на ${i?.name ?? "платформата"} (ф-ра ${i?.number ?? invoiceId})`, invoiceId, counterAccount: null, moneyAccount: "4982" });
  await refreshFiscalFor(t, date);
  return id;
}

/** only: засича само това плащане (бутонът „Намери фактурите“ в плащането), и предложенията с по-малка сигурност. */
export async function rematchCore(t: Tx, from: string, own: Set<string>, only?: number): Promise<RematchCounts> {
  const c: RematchCounts = { payments: 0, linked: 0, pos: 0, check: 0 };
  const lu = (await lockedUntil(t)) ?? "1900-01-01";
  const rows = only
    ? (await t.query<Row>(`select id, date::text, direction, amount, description, invoice_id, money_account, stmt_key from payments
        where id=$1 and money_account like '50%' and fiscal_id is null and date > $2 and coalesce(counter_account,'') <> '46x'`, [only, lu])).rows
    : (await t.query<Row>(`select id, date::text, direction, amount, description, invoice_id, money_account, stmt_key from payments
    where money_account like '50%' and fiscal_id is null and date >= $1 and date > $2
      and ((invoice_id is null and coalesce(counter_account,'498') in ('498','4982')) or (invoice_id is not null and description ~* 'payment on (tid|mypos)'))
    order by date, id`, [from, lu])).rows;
  if (only && !rows.length) return { ...c, note: "Това плащане не може да се засича наново (от заплатите, от касовия апарат или в приключен период)." };
  // при едно плащане: първо се откача от сегашната фактура, за да се търси наново
  if (only) for (const r of rows.filter((r) => r.invoice_id)) {
    await t.query("update payments set invoice_id=null, counter_account='498' where id=$1", [r.id]);
    r.invoice_id = null;
  }
  if (!rows.length) return c;
  // картовите плащания от терминала не са плащания по фактури: първо се откачат
  for (const r of rows.filter((r) => r.invoice_id)) {
    await t.query("update payments set invoice_id=null, counter_account='498' where id=$1", [r.id]);
    r.invoice_id = null;
  }
  const open = (await t.query<MInvoice>(`
    select i.id, i.kind, i.number, p.name party, i.date::text date,
      (i.net + i.vat - coalesce((select sum(amount) from payments where invoice_id=i.id),0)
        - coalesce((select sum(o.amount) from offsets o where o.out_invoice_id=i.id or o.in_invoice_id=i.id),0)
        - coalesce((select -sum(c.net+c.vat) from invoices c where c.ref_invoice_id=i.id and c.doc_type='credit' and c.annulled_at is null),0))::int "left"
    from invoices i join parties p on p.id=i.party_id
    where i.annulled_at is null and i.doc_type <> 'credit'`)).rows.filter((i) => i.left > 0);
  const pfDates = new Set<string>();
  const res = matchLines(rows.map((r) => ({ date: r.date, direction: r.direction, amount: r.amount, counterparty: "", description: r.description })), open, own);
  for (const [k, r] of rows.entries()) {
    const m = res[k];
    const repost = async (invoiceId: number | null, counter: string | null) => {
      await t.query("update payments set invoice_id=$2, counter_account=$3 where id=$1", [r.id, invoiceId, counter]);
      await unpost(t, "payment", r.id);
      await postPayment(t, r.id, { date: r.date, direction: r.direction, amount: r.amount, description: r.description, invoiceId, counterAccount: counter, moneyAccount: r.money_account });
    };
    if (only) c.note = m.kind === "none" ? "Не намерих фактура за това плащане. Изберете я ръчно от „Към какво е“." : m.reason;
    if (m.kind === "pos") {
      await repost(null, m.account); c.pos++;
      if (m.account === "4982") pfDates.add(r.date);
      for (const d of m.deduct ?? []) { await deductPlatformInvoice(t, d.id, d.amount, r.date); c.linked++; }
      continue;
    }
    // сигурно: фирма и сума, или номерата на фактурите в основанието
    if (m.kind === "invoice" && (m.confidence === "high" || m.byNumber || only)) {
      const total = m.alloc.reduce((s, a) => s + a.amount, 0);
      if (m.alloc.length === 1 && total === r.amount) await repost(m.alloc[0].id, null);
      else {
        // едно плащане за няколко фактури (и остатък без фактура): разделя се на части
        await unpost(t, "payment", r.id);
        await t.query("delete from payments where id=$1", [r.id]);
        const key = r.stmt_key ?? `${r.date}|${r.direction}|${r.amount}|${r.description.slice(0, 200)}`;
        const parts: { invoiceId: number | null; amount: number }[] = m.alloc.map((a) => ({ invoiceId: a.id, amount: a.amount }));
        if (r.amount > total) parts.push({ invoiceId: null, amount: r.amount - total });
        for (const p of parts) {
          const id = await createPayment(t, { date: r.date, direction: r.direction, amount: p.amount, description: r.description, invoiceId: p.invoiceId, counterAccount: p.invoiceId ? null : "498", moneyAccount: r.money_account });
          await t.query("update payments set stmt_key=$2 where id=$1", [id, key]);
        }
      }
      c.payments++; c.linked += m.alloc.length;
      if (r.amount > total) c.check++;
      continue;
    }
    if (m.kind === "invoice") c.check++;
  }
  // отчетът от касовия апарат за месеца взема сам платеното през платформите
  if (pfDates.size) await refreshFiscalFor(t, ...pfDates);
  return c;
}
