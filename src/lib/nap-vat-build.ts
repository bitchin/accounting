import "server-only";
import { napCodes } from "./nap-codes";
import { vatMonthQ, type VatMonth } from "./vat";
import { deklarTxt, pokupkiTxt, prodagbiTxt, viesTxt, type VatCompany } from "./nap-vat-files";
import { checkVatFiles, type Issue } from "./nap-check";

type Q = Parameters<typeof napCodes>[0];

/** Сглобява файловете за ДДС за месеца и ги проверява. Грешка при сглобяването също става проблем в списъка. */
export async function buildVatFiles(pg: Q, y: number, m: number, today: string, egn?: string | null) {
  const v: VatMonth = await vatMonthQ(pg, y, m, today);
  const c = (await pg.query<VatCompany>("select vat_no, eik, name, address, manager, accountant from settings where id=1")).rows[0];
  const rcSvc = new Set((await pg.query<{ id: number }>("select id from invoices where rc_type='services' and date between $1 and $2",
    [`${y}-${String(m).padStart(2, "0")}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)])).rows.map((r) => r.id));
  const nc = await napCodes(pg);
  const sub = { egn: egn || nc.manager_egn, name: c.manager, city: nc.city, postcode: nc.postcode, address: c.address, role: "R" as const };
  const files: Partial<Record<"deklar" | "prodagbi" | "pokupki" | "vies", string>> = {};
  const issues: Issue[] = [];
  const make = (k: keyof typeof files, file: string, fn: () => string) => { try { files[k] = fn(); } catch (e) { issues.push({ file, level: "error", msg: e instanceof Error ? e.message : String(e) }); } };
  make("deklar", "DEKLAR.TXT", () => deklarTxt(v, c));
  make("prodagbi", "PRODAGBI.TXT", () => prodagbiTxt(v, c, rcSvc));
  make("pokupki", "POKUPKI.TXT", () => pokupkiTxt(v, c));
  if (v.vies.length) make("vies", "VIES.TXT", () => viesTxt(v, c, sub));
  if (files.deklar !== undefined && files.prodagbi !== undefined && files.pokupki !== undefined)
    issues.push(...checkVatFiles({ deklar: files.deklar, prodagbi: files.prodagbi, pokupki: files.pokupki, vies: files.vies }, y, m));
  return { v, files, issues };
}
