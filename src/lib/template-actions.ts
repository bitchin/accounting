"use server";
import { requireRole } from "./access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "./db";
import { BUILT_IN, CATEGORIES } from "./templates";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const back = (url: string, err: string): never => redirect(`${url}${url.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);
const done = (url: string): never => { revalidatePath("/documents"); redirect(url); };

export async function saveTemplate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id")) || 0;
  const name = str(fd.get("name")), body = String(fd.get("body") ?? "");
  const category = (CATEGORIES as readonly string[]).includes(str(fd.get("category"))) ? str(fd.get("category")) : "Свободни документи";
  const url = id ? `/documents/${id}/edit` : "/documents/new";
  if (!name) back(url, "Въведете име на шаблона.");
  if (!body.trim()) back(url, "Шаблонът е празен.");
  let newId = id;
  if (id) await pg.query("update doc_templates set name=$2, category=$3, body=$4, updated_at=now() where id=$1", [id, name, category, body]);
  else newId = (await pg.query<{ id: number }>("insert into doc_templates (name, category, body) values ($1,$2,$3) returning id", [name, category, body])).rows[0].id;
  done(`/documents/${newId}/fill?saved=1`);
}

export async function duplicateTemplate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const t = (await pg.query<{ name: string; category: string; body: string }>("select name, category, body from doc_templates where id=$1", [id])).rows[0];
  if (!t) redirect("/documents");
  const newId = (await pg.query<{ id: number }>("insert into doc_templates (name, category, body) values ($1,$2,$3) returning id", [`${t.name} (копие)`, t.category, t.body])).rows[0].id;
  done(`/documents/${newId}/edit`);
}

export async function deleteTemplate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const t = (await pg.query<{ builtin_key: string | null }>("select builtin_key from doc_templates where id=$1", [id])).rows[0];
  if (t?.builtin_key) back(`/documents/${id}/edit`, "Вграденият шаблон не се изтрива. Можете да го върнете към първоначалния текст.");
  await pg.query("delete from doc_templates where id=$1", [id]);
  done("/documents?deleted=1");
}

export async function resetTemplate(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  const t = (await pg.query<{ builtin_key: string | null }>("select builtin_key from doc_templates where id=$1", [id])).rows[0];
  const b = BUILT_IN.find((x) => x.key === t?.builtin_key);
  if (!b) back(`/documents/${id}/edit`, "Това не е вграден шаблон.");
  await pg.query("update doc_templates set name=$2, category=$3, body=$4, updated_at=now() where id=$1", [id, b!.name, b!.category, b!.body]);
  done(`/documents/${id}/edit?reset=1`);
}

/** Запазва попълнения документ в архива (и към служителя, ако има такъв). */
export async function saveGenerated(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const body = String(fd.get("body") ?? "");
  if (!body.trim()) back("/documents", "Документът е празен.");
  const id = (await pg.query<{ id: number }>("insert into generated_docs (template_id, name, employee_id, body) values ($1,$2,$3,$4) returning id",
    [Number(fd.get("template_id")) || null, str(fd.get("name")) || "Документ", Number(fd.get("employee_id")) || null, body])).rows[0].id;
  revalidatePath("/", "layout");
  redirect(`/documents/saved/${id}?new=1`);
}

export async function deleteGenerated(fd: FormData) {
  await requireRole("accountant");
  const pg = await db();
  const id = Number(fd.get("id"));
  await pg.query("delete from generated_docs where id=$1", [id]);
  done("/documents?tab=saved&deleted=1");
}
