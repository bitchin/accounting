"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { DOC_KINDS, ensureSalesDocs, nextDocNo, type DocKind } from "./sales-docs";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const num = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", ".")) || 0;
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

export async function saveSalesDoc(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureSalesDocs(pg);
  const id = Number(fd.get("id")) || 0;
  const kind = str(fd.get("kind")) as DocKind;
  if (!DOC_KINDS[kind]) back("/sales-docs", "Непознат вид документ.");
  const url = id ? `/sales-docs/${id}` : `/sales-docs/new?kind=${kind}`;
  const party = Number(fd.get("party_id")), date = str(fd.get("date"));
  if (!party || !/^\d{4}-\d{2}-\d{2}$/.test(date)) back(url, "Изберете фирма и дата.");
  const all = (k: string) => fd.getAll(k).map((v) => str(v));
  const desc = all("line_desc"), unit = all("line_unit"), qty = all("line_qty"), price = all("line_price"), rate = all("line_rate"), disc = all("line_disc"), item = all("line_item");
  const lines = desc.map((d, i) => ({ d, unit: unit[i] || "бр.", qty: num(qty[i] ?? "") || 1, price: Math.round(num(price[i] ?? "") * 100), rate: [0, 9, 20].includes(Number(rate[i])) ? Number(rate[i]) : 20,
    disc: Math.min(100, Math.max(0, num(disc[i] ?? ""))), item: Number(item[i]) > 0 ? Number(item[i]) : null })).filter((l) => l.d);
  if (!lines.length) back(url, "Добавете поне един ред.");
  const valid = str(fd.get("valid_until")) || null, note = str(fd.get("note")) || null, status = str(fd.get("status")) || DOC_KINDS[kind].statuses[0];
  let docId = id;
  await pg.transaction(async (t) => {
    if (id) {
      if ((await t.query("select 1 from sales_docs where id=$1 and invoice_id is not null", [id])).rows.length) throw new Error("По документа вече има издадена фактура и той не се променя.");
      await t.query("update sales_docs set party_id=$2, date=$3, valid_until=$4, status=$5, note=$6 where id=$1", [id, party, date, valid, status, note]);
      await t.query("delete from sales_doc_lines where doc_id=$1", [id]);
    } else {
      docId = (await t.query<{ id: number }>("insert into sales_docs (kind, number, party_id, date, valid_until, status, note) values ($1,$2,$3,$4,$5,$6,$7) returning id",
        [kind, str(fd.get("number")) || await nextDocNo(t, kind), party, date, valid, status, note])).rows[0].id;
    }
    for (const [i, l] of lines.entries())
      await t.query("insert into sales_doc_lines (doc_id, pos, description, unit, qty, price, vat_rate, discount_pct, item_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [docId, i + 1, l.d, l.unit, l.qty, l.price, l.rate, l.disc, l.item]);
    await audit(t, id ? "update" : "create", "sales_doc", docId, { kind });
  }).catch((e) => back(url, e instanceof Error ? e.message : "Грешка при записа."));
  revalidatePath("/", "layout");
  redirect(`/sales-docs/${docId}?saved=1`);
}

export async function setSalesDocStatus(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureSalesDocs(pg);
  const id = Number(fd.get("id")), status = str(fd.get("status"));
  const d = (await pg.query<{ kind: DocKind }>("select kind from sales_docs where id=$1", [id])).rows[0];
  if (d && DOC_KINDS[d.kind].statuses.includes(status)) await pg.query("update sales_docs set status=$2 where id=$1", [id, status]);
  revalidatePath("/", "layout");
  redirect(`/sales-docs/${id}?saved=1`);
}

export async function deleteSalesDoc(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  await ensureSalesDocs(pg);
  const id = Number(fd.get("id"));
  const d = (await pg.query<{ kind: DocKind; invoice_id: number | null }>("select kind, invoice_id from sales_docs where id=$1", [id])).rows[0];
  if (d?.invoice_id) back(`/sales-docs/${id}`, "Има издадена фактура по този документ. Първо изтрийте или анулирайте фактурата.");
  await pg.query("delete from sales_docs where id=$1", [id]);
  await audit(pg, "delete", "sales_doc", id, {});
  revalidatePath("/", "layout");
  redirect(`/sales-docs?kind=${d?.kind ?? "offer"}&deleted=1`);
}
