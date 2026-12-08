// Прикачени файлове (сканирани документи, снимки, PDF) към фактури, плащания, записи, активи и служители
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { activeCompanyId, dataDir, listCompanies } from "./db";

type Q = PGlite | Transaction;

export const ENTITIES = { invoice: "Фактура", payment: "Плащане", entry: "Счетоводен запис", asset: "Актив", employee: "Служител", fiscal: "Отчет от касов апарат" } as const;
export type Entity = keyof typeof ENTITIES;
export const isEntity = (s: string): s is Entity => s in ENTITIES;
export const MAX_ATTACHMENT = 15 * 1024 * 1024;

const ready = new WeakSet<object>();
export async function ensureAttachments(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(`create table if not exists attachments (id serial primary key, entity text not null, entity_id int not null, file_name text not null, stored text not null,
    mime text not null, size int not null, uploaded_by text, created_at timestamptz default now(), deleted boolean not null default false);
    create index if not exists attachments_entity on attachments (entity, entity_id);
    create table if not exists scan_drafts (file_id int primary key, data jsonb not null, updated_at timestamptz default now());
    alter table attachments add column if not exists fp text[]`);
  ready.add(pg);
}

/** Папката на активната фирма (както при входящите документи). */
export async function companyDir() {
  const cid = await activeCompanyId();
  const c = listCompanies().find((x) => x.id === cid);
  return c?.legacy ? dataDir() : path.join(dataDir(), "companies", cid);
}
export const filesDir = (cdir: string) => path.join(cdir, "files");

export type Attachment = { id: number; file_name: string; stored: string; mime: string; size: number; uploaded_by: string | null; created_at: string };

export async function listAttachments(pg: Q, entity: Entity, id: number) {
  await ensureAttachments(pg);
  return (await pg.query<Attachment>("select id, file_name, stored, mime, size, uploaded_by, created_at::text from attachments where entity=$1 and entity_id=$2 and not deleted order by id", [entity, id])).rows;
}

export async function countAttachments(pg: Q, entity: Entity, ids: number[]) {
  await ensureAttachments(pg);
  if (!ids.length) return new Map<number, number>();
  return new Map((await pg.query<{ entity_id: number; n: number }>("select entity_id, count(*)::int n from attachments where entity=$1 and entity_id = any($2::int[]) and not deleted group by 1", [entity, ids])).rows.map((r) => [r.entity_id, r.n]));
}

/** Записва файл и го връзва към документа. */
export async function saveAttachment(pg: Q, entity: Entity, entityId: number, f: { name: string; type: string; bytes: Buffer }, who: string, cdir?: string) {
  await ensureAttachments(pg);
  const dir = filesDir(cdir ?? (await companyDir()));
  fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(f.name) || "").toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 6);
  const stored = `${randomUUID()}${ext}`;
  fs.writeFileSync(path.join(dir, stored), f.bytes);
  return (await pg.query<{ id: number }>("insert into attachments (entity, entity_id, file_name, stored, mime, size, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [entity, entityId, f.name.slice(0, 200) || "файл", stored, f.type || "application/octet-stream", f.bytes.length, who])).rows[0].id;
}

/** Премества прикачените файлове от стар към нов id (напр. при редакция на ръчен запис, който получава нов номер). */
export async function moveAttachments(pg: Q, entity: Entity, from: number, to: number) {
  await ensureAttachments(pg);
  await pg.query("update attachments set entity_id=$3 where entity=$1 and entity_id=$2", [entity, from, to]);
}

export const safeMime = (m: string) => (/^(image\/(png|jpeg|webp|gif|heic)|application\/pdf)$/.test(m) ? m : "application/octet-stream");
