import "server-only";
import { db } from "./db";
import { latestRates } from "./fx";

/** Данни за формата на фактура: последни курсове и дали фирмата има частичен данъчен кредит. */
export async function fxFormProps() {
  const pg = await db();
  const st = (await pg.query<{ vat_coef: string | null }>("select vat_coef::text from settings where id=1")).rows[0];
  return { fxRates: await latestRates(pg), partialCreditOn: st?.vat_coef != null && Number(st.vat_coef) < 1 };
}
