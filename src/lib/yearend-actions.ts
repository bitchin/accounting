"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, db, lockedUntil, post, unpost } from "./db";
import { yearEnd, ZKPO_ARTICLES, ZKPO_DDL } from "./yearend";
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
  if (lu && lu >= `${y}-12-31`) redirect(`/yearend?y=${y}&err=${encodeURIComponent(`Годината е заключена (до ${lu.split("-").reverse().join(".")}). Собственикът може да [отключи периода](/settings#lock) от „Данни за фирмата“.`)}`);
  await pg.transaction(async (t) => { await unpost(t, "yearclose", y); await audit(t, "reopen", "year", y); });
  revalidatePath("/", "layout");
  redirect(`/yearend?y=${y}`);
}

/** Ръчно данъчно преобразуване за годишната декларация по ЗКПО. */
export async function addZkpoAdjust(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), url = `/yearend/zkpo?y=${y}`;
  const art = ZKPO_ARTICLES.find((a) => a.key === String(fd.get("article")));
  const amount = Math.round(parseFloat(String(fd.get("amount") ?? "").replace(/\s/g, "").replace(",", ".")) * 100);
  if (!art || !(amount > 0)) redirect(`${url}&err=${encodeURIComponent("Изберете вида и въведете положителна сума.")}`);
  const pg = await db();
  await pg.exec(ZKPO_DDL);
  if ((await pg.query("select 1 from journal where doc_type='yearclose' and extract(year from date)=$1", [y])).rows.length)
    redirect(`${url}&err=${encodeURIComponent("Годината е приключена. Отменете приключването, за да се преизчисли данъкът с новото преобразуване.")}`);
  const id = (await pg.query<{ id: number }>("insert into zkpo_adjust (year, article, label, amount, note) values ($1,$2,$3,$4,$5) returning id", [y, art.key, art.label, amount, String(fd.get("note") ?? "").trim() || null])).rows[0].id;
  await audit(pg, "create", "zkpo_adjust", id, { year: y, article: art.key, amount });
  revalidatePath("/", "layout");
  redirect(url);
}

export async function deleteZkpoAdjust(fd: FormData) {
  await requireRole("accountant");
  const y = Number(fd.get("year")), id = Number(fd.get("id"));
  const pg = await db();
  await pg.exec(ZKPO_DDL);
  if ((await pg.query("select 1 from journal where doc_type='yearclose' and extract(year from date)=$1", [y])).rows.length)
    redirect(`/yearend/zkpo?y=${y}&err=${encodeURIComponent("Годината е приключена. Първо отменете приключването.")}`);
  await pg.query("delete from zkpo_adjust where id=$1 and year=$2", [id, y]);
  await audit(pg, "delete", "zkpo_adjust", id, { year: y });
  revalidatePath("/", "layout");
  redirect(`/yearend/zkpo?y=${y}`);
}
