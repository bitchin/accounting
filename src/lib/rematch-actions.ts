"use server";
// „Засечи отново“: вече качените банкови плащания без фактура се засичат наново с фактурите
// (след като са качени още фактури или е подобрено засичането).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, createPayment, db, lockedUntil, postPayment, unpost } from "./db";
import { matchLines, type MInvoice } from "./match-core";
import { ownWords } from "./matching";

type Row = { id: number; date: string; direction: "in" | "out"; amount: number; description: string; invoice_id: number | null; money_account: string; stmt_key: string | null };

export async function rematchBank(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(fd.get("from") ?? "")) ? String(fd.get("from")) : "1900-01-01";
  const own = await ownWords(pg);
  let linked = 0, payments = 0, pos = 0, check = 0;
  await pg.transaction(async (t) => {
    const lu = (await lockedUntil(t)) ?? "1900-01-01";
    const rows = (await t.query<Row>(`select id, date::text, direction, amount, description, invoice_id, money_account, stmt_key from payments
      where money_account like '50%' and fiscal_id is null and date >= $1 and date > $2
        and ((invoice_id is null and coalesce(counter_account,'498')='498') or (invoice_id is not null and description ~* 'payment on (tid|mypos)'))
      order by date, id`, [from, lu])).rows;
    if (!rows.length) return;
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
    const res = matchLines(rows.map((r) => ({ date: r.date, direction: r.direction, amount: r.amount, counterparty: "", description: r.description })), open, own);
    for (const [k, r] of rows.entries()) {
      const m = res[k];
      if (m.kind === "pos") {
        await t.query("update payments set counter_account=$2 where id=$1", [r.id, m.account]);
        await unpost(t, "payment", r.id);
        await postPayment(t, r.id, { date: r.date, direction: r.direction, amount: r.amount, description: r.description, counterAccount: m.account, moneyAccount: r.money_account });
        pos++;
      } else if (m.kind === "invoice" && m.confidence === "high") {
        if (m.alloc.length === 1 && m.alloc[0].amount === r.amount) {
          await t.query("update payments set invoice_id=$2, counter_account=null where id=$1", [r.id, m.alloc[0].id]);
          await unpost(t, "payment", r.id);
          await postPayment(t, r.id, { date: r.date, direction: r.direction, amount: r.amount, description: r.description, invoiceId: m.alloc[0].id, moneyAccount: r.money_account });
          payments++;
        } else {
          // едно плащане за няколко фактури: разделя се на части, по една за всяка фактура
          await unpost(t, "payment", r.id);
          await t.query("delete from payments where id=$1", [r.id]);
          const key = r.stmt_key ?? `${r.date}|${r.direction}|${r.amount}|${r.description.slice(0, 200)}`;
          for (const a of m.alloc) {
            const id = await createPayment(t, { date: r.date, direction: r.direction, amount: a.amount, description: r.description, invoiceId: a.id, moneyAccount: r.money_account });
            await t.query("update payments set stmt_key=$2 where id=$1", [id, key]);
          }
          payments++;
        }
        linked += m.alloc.length;
      } else if (m.kind === "invoice") {
        check++;
      } else if (r.invoice_id === null && /payment on (tid|mypos)/i.test(r.description)) {
        pos++;
      }
    }
    await audit(t, "rematch", "payment", null, { from, payments, linked, pos, check });
  });
  revalidatePath("/", "layout");
  redirect(`/bank?rematched=${payments}&linked=${linked}&pos=${pos}&check=${check}`);
}
