"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPayment, db, post, postCivil, unpost } from "./db";
import { calcCivil } from "./civil";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const cents = (v: FormDataEntryValue | null) => Math.round(parseFloat(String(v ?? "0").replace(/\s/g, "").replace(",", ".")) * 100) || 0;
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/", "layout"); redirect(url); };
export async function saveCivil(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")) || 0;
  const url = id ? `/civil/${id}` : "/civil/new";
  const name = str(fd.get("name")), egn = str(fd.get("egn")), description = str(fd.get("description")), date = str(fd.get("date"));
  const amount = cents(fd.get("amount")), insured = fd.get("insured") === "on";
  if (!name || !description) back(url, "Попълнете име и описание на работата.");
  if (!/^\d{10}$/.test(egn)) back(url, "ЕГН трябва да е 10 цифри.");
  if (!(amount > 0)) back(url, "Сумата трябва да е положителна.");
  if (!date) back(url, "Въведете дата.");
  let newId = id;
  await pg.transaction(async (t) => {
    if (id) {
      const paid = (await t.query<{ paid_on: string | null }>("select paid_on::text from civil_contracts where id=$1", [id])).rows[0]?.paid_on;
      if (paid) return;
      await t.query("update civil_contracts set name=$2, egn=$3, description=$4, date=$5, amount=$6, insured=$7, iban=$8 where id=$1", [id, name, egn, description, date, amount, insured, str(fd.get("iban")) || null]);
      await unpost(t, "civil", id);
    } else {
      newId = (await t.query<{ id: number }>("insert into civil_contracts (name, egn, description, date, amount, insured, iban) values ($1,$2,$3,$4,$5,$6,$7) returning id",
        [name, egn, description, date, amount, insured, str(fd.get("iban")) || null])).rows[0].id;
    }
    await postCivil(t, newId);
  });
  done(`/civil/${newId}?saved=1`);
}

export async function payCivil(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")), date = str(fd.get("date"));
  const c = (await pg.query<{ name: string; amount: number; insured: boolean; paid_on: string | null }>("select name, amount, insured, paid_on::text from civil_contracts where id=$1", [id])).rows[0];
  if (!c) redirect("/civil");
  if (c.paid_on) back(`/civil/${id}`, "Вече е платено.");
  const x = calcCivil(c.amount, c.insured);
  await pg.transaction(async (t) => {
    await createPayment(t, { date, direction: "out", amount: x.net, description: `Граждански договор №${id}: ${c.name}`, counterAccount: "422" });
    const toState = x.empTotal + x.tax + x.erTotal;
    const pid = (await t.query<{ id: number }>("insert into payments (date, direction, amount, description, counter_account) values ($1,'out',$2,$3,'46x') returning id", [date, toState, `Данъци и осигуровки по граждански договор №${id} (НАП)`])).rows[0].id;
    await post(t, date, "payment", pid, `Данъци и осигуровки по граждански договор №${id}`,
      [["4611", x.empPension + x.erPension, 0], ["4613", x.empDzpo + x.erDzpo, 0], ["4612", x.empZo + x.erZo, 0], ["4542", x.tax, 0], ["503", 0, toState]]);
    await t.query("update civil_contracts set paid_on=$2 where id=$1", [id, date]);
  });
  done(`/civil/${id}?paid=1`);
}

export async function deleteCivil(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const c = (await pg.query<{ paid_on: string | null }>("select paid_on::text from civil_contracts where id=$1", [id])).rows[0];
  if (c?.paid_on) back(`/civil/${id}`, "Договорът е платен. Първо изтрийте плащанията в раздел Банка.");
  await pg.transaction(async (t) => {
    await unpost(t, "civil", id);
    await t.query("delete from civil_contracts where id=$1", [id]);
  });
  done("/civil?deleted=1");
}
