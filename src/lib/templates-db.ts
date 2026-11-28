import "server-only";
import { db } from "./db";
import { BUILT_IN } from "./templates";

export type TemplateRow = { id: number; name: string; category: string; body: string; builtin_key: string | null; updated_at: string };
export type GeneratedDoc = { id: number; template_id: number | null; name: string; employee_id: number | null; employee: string | null; body: string; created_at: string };

/** Вградените шаблони се добавят при първо отваряне за всяка фирма. */
async function ensureBuiltIns() {
  const pg = await db();
  const n = (await pg.query<{ n: number }>("select count(*)::int n from doc_templates where builtin_key is not null")).rows[0].n;
  if (n > 0) return;
  for (const t of BUILT_IN) await pg.query("insert into doc_templates (name, category, body, builtin_key) values ($1,$2,$3,$4)", [t.name, t.category, t.body, t.key]);
}

export async function listTemplates(): Promise<TemplateRow[]> {
  await ensureBuiltIns();
  const pg = await db();
  return (await pg.query<TemplateRow>("select id, name, category, body, builtin_key, updated_at::text from doc_templates order by category, name")).rows;
}
export async function getTemplate(id: number): Promise<TemplateRow | null> {
  await ensureBuiltIns();
  const pg = await db();
  return (await pg.query<TemplateRow>("select id, name, category, body, builtin_key, updated_at::text from doc_templates where id=$1", [id])).rows[0] ?? null;
}
export async function listGenerated(employeeId?: number): Promise<GeneratedDoc[]> {
  const pg = await db();
  return (await pg.query<GeneratedDoc>(`select g.id, g.template_id, g.name, g.employee_id, e.name employee, g.body, g.created_at::text
    from generated_docs g left join employees e on e.id=g.employee_id ${employeeId ? "where g.employee_id=$1" : ""} order by g.created_at desc, g.id desc limit 200`,
    employeeId ? [employeeId] : [])).rows;
}
export async function getGenerated(id: number): Promise<GeneratedDoc | null> {
  const pg = await db();
  return (await pg.query<GeneratedDoc>(`select g.id, g.template_id, g.name, g.employee_id, e.name employee, g.body, g.created_at::text
    from generated_docs g left join employees e on e.id=g.employee_id where g.id=$1`, [id])).rows[0] ?? null;
}
