"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { createApiKey } from "./api-keys";
import { ensureEinvoice } from "./einvoice-db";

export type NewKeyState = { key?: string; name?: string; err?: string } | undefined;

/** Нов ключ. Връща пълния ключ само този път. */
export async function createKeyAction(_prev: NewKeyState, fd: FormData): Promise<NewKeyState> {
  const { user, companyId } = await requireRole("owner");
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { err: "Напишете име на ключа, напр. „Онлайн магазин“." };
  const scope = fd.get("scope") === "read" ? "read" : "write";
  const pg = await db();
  const { id, key } = await createApiKey(pg, companyId, name, scope, user.username);
  await audit(pg, "create", "api_key", id, { name, scope });
  revalidatePath("/settings/api");
  return { key, name };
}

export async function revokeKeyAction(fd: FormData) {
  await requireRole("owner");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureEinvoice(pg);
  await pg.query("update api_keys set revoked_at=now() where id=$1 and revoked_at is null", [id]);
  await audit(pg, "revoke", "api_key", id);
  revalidatePath("/settings/api");
}

export async function deleteKeyAction(fd: FormData) {
  await requireRole("owner");
  const id = Number(fd.get("id"));
  const pg = await db();
  await ensureEinvoice(pg);
  await pg.query("delete from api_keys where id=$1 and revoked_at is not null", [id]);
  await pg.query("delete from api_idem where key_id=$1", [id]);
  await audit(pg, "delete", "api_key", id);
  revalidatePath("/settings/api");
}
