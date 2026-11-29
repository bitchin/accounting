// Кодове, нужни за файловете към НАП: НКПД на длъжността, КИД на дейността, ЕКАТТЕ на мястото на работа, ЕГН на управителя (за VIES)
import type { PGlite, Transaction } from "@electric-sql/pglite";

const ready = new WeakSet<object>();
export async function ensureNapCodes(pg: PGlite | Transaction) {
  if (ready.has(pg)) return;
  await pg.exec(`alter table employees add column if not exists nkpd text;
alter table settings add column if not exists kid text;
alter table settings add column if not exists ekatte text;
alter table settings add column if not exists manager_egn text;
alter table settings add column if not exists city text;
alter table settings add column if not exists postcode text;
alter table settings add column if not exists noi_ro int;`);
  ready.add(pg);
}
export type NapCodes = { kid: string; ekatte: string; manager_egn: string; city: string; postcode: string; noi_ro: number | null };
export async function napCodes(pg: PGlite | Transaction): Promise<NapCodes> {
  await ensureNapCodes(pg);
  const r = (await pg.query<Partial<NapCodes>>("select kid, ekatte, manager_egn, city, postcode, noi_ro from settings limit 1")).rows[0] ?? {};
  return { kid: r.kid ?? "", ekatte: r.ekatte ?? "", manager_egn: r.manager_egn ?? "", city: r.city ?? "", postcode: r.postcode ?? "", noi_ro: r.noi_ro ?? null };
}
export async function employeeNkpd(pg: PGlite | Transaction): Promise<Map<number, string>> {
  await ensureNapCodes(pg);
  return new Map((await pg.query<{ id: number; nkpd: string | null }>("select id, nkpd from employees")).rows.map((r) => [r.id, r.nkpd ?? ""]));
}
