"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db, nextDocNumber, post, unpost, vatLocked } from "./db";
import { PROTOCOL_ACCOUNTS, PROTOCOL_KIND, type ProtocolKind } from "./vat-protocols";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round((parseFloat(str(v).replace(/\s/g, "").replace(",", ".")) || 0) * 100);
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Нов или редактиран протокол: записва и осчетоводява Дт сметка / Кт 4532. */
export async function saveVatProtocol(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id")) || 0, url = id ? `/vat/protocols/${id}` : "/vat/protocols";
  const kind = str(fd.get("kind")) as ProtocolKind;
  if (!PROTOCOL_KIND[kind]) back(url, "Изберете вида на протокола.");
  const date = str(fd.get("date")), description = str(fd.get("description"));
  const base = cents(fd.get("base")), rate = Number(fd.get("vat_rate")) === 9 ? 9 : 20;
  const account = PROTOCOL_ACCOUNTS.some(([a]) => a === str(fd.get("account"))) ? str(fd.get("account")) : "609";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !description || !(base > 0)) back(url, "Попълнете датата, описанието и данъчната основа.");
  const vat = Math.round((base * rate) / 100);
  const pg = await db();
  let pid = id;
  try {
    await pg.transaction(async (t) => {
      if (await vatLocked(t, date)) throw new Error("ДДС месецът на тази дата е приключен. Изберете дата в отворен месец.");
      if (id) {
        const old = (await t.query<{ date: string }>("select date::text from vat_protocols where id=$1", [id])).rows[0];
        if (!old) throw new Error("Протоколът не е намерен.");
        if (await vatLocked(t, old.date)) throw new Error("ДДС месецът на протокола е приключен.");
        await unpost(t, "vat_protocol", id);
        await t.query("update vat_protocols set kind=$2, date=$3, description=$4, base=$5, vat_rate=$6, vat=$7, account=$8, note=$9 where id=$1",
          [id, kind, date, description, base, rate, vat, account, str(fd.get("note")) || null]);
      } else {
        const number = await nextDocNumber(t);
        pid = (await t.query<{ id: number }>("insert into vat_protocols (kind, number, date, description, base, vat_rate, vat, account, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
          [kind, number, date, description, base, rate, vat, account, str(fd.get("note")) || null])).rows[0].id;
      }
      await post(t, date, "vat_protocol", pid, `Протокол по чл. 117 ЗДДС: ${PROTOCOL_KIND[kind].short}, ${description}`, [[account, vat, 0], ["4532", 0, vat]]);
      await audit(t, id ? "update" : "create", "vat_protocol", pid, { kind, base, vat });
    });
  } catch (e) { back(url, msg(e)); }
  revalidatePath("/", "layout");
  redirect(`/vat/protocols/${pid}?saved=1`);
}

export async function deleteVatProtocol(fd: FormData) {
  await requireRole("accountant");
  const id = Number(fd.get("id"));
  const pg = await db();
  try {
    await pg.transaction(async (t) => {
      const p = (await t.query<{ date: string }>("select date::text from vat_protocols where id=$1", [id])).rows[0];
      if (!p) return;
      if (await vatLocked(t, p.date)) throw new Error("ДДС месецът на протокола е приключен. Отворете го отново, ако наистина трябва.");
      await unpost(t, "vat_protocol", id);
      await t.query("delete from vat_protocols where id=$1", [id]);
      await audit(t, "delete", "vat_protocol", id, {});
    });
  } catch (e) { back(`/vat/protocols/${id}`, msg(e)); }
  revalidatePath("/", "layout");
  redirect("/vat/protocols?deleted=1");
}
