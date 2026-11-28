"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db, lockedUntil, post, unpost } from "./db";
import { yearEnd } from "./yearend";
import { NOW } from "./queries";

/** Приключва годината: приходите и разходите отиват в 123, данъкът по ЗКПО се начислява (Дт 123 / Кт 4541). */
export async function closeYear(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  if (y >= NOW.year) redirect(`/yearend?y=${y}&err=${encodeURIComponent("Годината още не е приключила.")}`);
  const pg = await db();
  const r = await yearEnd(y);
  if (r.closed) redirect(`/yearend?y=${y}`);
  const { rows } = await pg.query<{ account: string; s: number }>(
    `select l.account, sum(l.debit-l.credit)::int s from journal j join journal_lines l on l.entry_id=j.id
     where j.date between $1 and $2 and j.doc_type<>'yearclose' and (l.account like '6%' or l.account like '7%') group by l.account having sum(l.debit-l.credit)<>0`, [`${y}-01-01`, `${y}-12-31`]);
  const lines: [string, number, number][] = rows.map((x) => [x.account, x.s < 0 ? -x.s : 0, x.s > 0 ? x.s : 0]);
  const net = lines.reduce((t, l) => t + l[1] - l[2], 0); // >0 = печалба
  if (net) lines.push(["123", net < 0 ? -net : 0, net > 0 ? net : 0]);
  const date = `${y}-12-31`;
  await pg.transaction(async (t) => {
    if (lines.length) await post(t, date, "yearclose", y, `Приключване на приходите и разходите за ${y}`, lines);
    if (r.tax) await post(t, date, "yearclose", y, `Данък по ЗКПО за ${y}`, [["123", r.tax, 0], ["4541", 0, r.tax]]);
    await audit(t, "close", "year", y, { profit: net, tax: r.tax });
    // по желание: заключване на годината, за да не се променя след приключването
    if (fd.get("lock") === "on") {
      const lu = await lockedUntil(t);
      if (!lu || lu < date) { await t.query("update settings set locked_until=$1 where id=1", [date]); await audit(t, "lock", "period", null, { locked_until: date, previous: lu }); }
    }
  });
  revalidatePath("/", "layout");
  redirect(`/yearend?y=${y}&closed=1`);
}

export async function reopenYear(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year"));
  const pg = await db();
  const lu = await lockedUntil(pg);
  if (lu && lu >= `${y}-12-31`) redirect(`/yearend?y=${y}&err=${encodeURIComponent(`Годината е заключена (до ${lu.split("-").reverse().join(".")}). Собственикът може да отключи периода от „Данни за фирмата“.`)}`);
  await pg.transaction(async (t) => { await unpost(t, "yearclose", y); await audit(t, "reopen", "year", y); });
  revalidatePath("/", "layout");
  redirect(`/yearend?y=${y}`);
}
