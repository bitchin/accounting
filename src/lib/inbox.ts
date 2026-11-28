import type { PGlite, Transaction } from "@electric-sql/pglite";

const ready = new WeakSet<object>();
export async function ensureInbox(pg: PGlite | Transaction) {
  if (ready.has(pg)) return;
  await pg.exec(`create table if not exists inbox_docs (id serial primary key, file_name text not null, stored text not null, mime text not null, size int not null,
    note text not null default '', uploaded_by text, created_at timestamptz default now(), status text not null default 'pending', comment text,
    reviewed_by text, reviewed_at timestamptz, deleted boolean not null default false)`);
  ready.add(pg);
}
export type InboxDoc = { id: number; file_name: string; stored: string; mime: string; size: number; note: string; uploaded_by: string | null; created_at: string; status: "pending" | "approved" | "rejected"; comment: string | null; reviewed_by: string | null };
export async function listInbox(pg: PGlite) {
  await ensureInbox(pg);
  return (await pg.query<InboxDoc>("select id, file_name, stored, mime, size, note, uploaded_by, created_at::text, status, comment, reviewed_by from inbox_docs where not deleted order by (status='pending') desc, created_at desc")).rows;
}

/** Записва качен файл във входящите документи на фирмата. Връща id. */
export async function saveInboxFile(pg: PGlite, companyDir: string, f: { name: string; type: string; bytes: Buffer }, note: string, who: string) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  await ensureInbox(pg);
  const dir = path.join(companyDir, "inbox");
  fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(f.name) || "").toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 6);
  const stored = `${randomUUID()}${ext}`;
  fs.writeFileSync(path.join(dir, stored), f.bytes);
  return (await pg.query<{ id: number }>("insert into inbox_docs (file_name, stored, mime, size, note, uploaded_by) values ($1,$2,$3,$4,$5,$6) returning id",
    [f.name.slice(0, 200), stored, f.type || "application/octet-stream", f.bytes.length, note.slice(0, 500), who])).rows[0].id;
}
