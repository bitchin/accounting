import "server-only";
import type { PGlite } from "@electric-sql/pglite";
import { db } from "./db";
import { getCompany } from "./queries";
import { DEFAULT_LETTERHEAD, type Letterhead, type LetterheadView } from "./letterhead-types";

// Бланката на фирмата: лого, цвят, данни в горния и долния колонтитул, печат и подпис.
// Пази се в отделна таблица на базата на фирмата, така че всяка фирма има своя.

async function ensure(pg: PGlite) {
  await pg.exec("create table if not exists letterhead (id int primary key default 1 check (id = 1), data jsonb not null default '{}'::jsonb, updated_at timestamptz default now())");
}

export async function getLetterhead(pg?: PGlite): Promise<Letterhead> {
  const p = pg ?? (await db());
  await ensure(p);
  const r = (await p.query<{ data: Partial<Letterhead> }>("select data from letterhead where id=1")).rows[0];
  const d = r?.data ?? {};
  return { ...DEFAULT_LETTERHEAD, ...d, show: { ...DEFAULT_LETTERHEAD.show, ...(d.show ?? {}) } };
}

export async function saveLetterhead(lh: Letterhead) {
  const pg = await db();
  await ensure(pg);
  await pg.query("insert into letterhead (id, data, updated_at) values (1, $1, now()) on conflict (id) do update set data=excluded.data, updated_at=now()", [JSON.stringify(lh)]);
}

/** Всичко, нужно за рисуване на бланката: настройките + данните на фирмата. */
export async function letterheadView(): Promise<LetterheadView> {
  const [lh, c] = await Promise.all([getLetterhead(), getCompany()]);
  return { ...lh, company: { name: c.name, eik: c.eik, vat_no: c.vat_registered ? c.vat_no : "", address: c.address, phone: c.phone, email: c.email, iban: c.iban, bank: c.bank, manager: c.manager } };
}
