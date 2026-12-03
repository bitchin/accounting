// Валутни курсове: референтните курсове на ЕЦБ (БНБ ги публикува като официални от въвеждането на еврото).
// Курсът е брой единици валута за 1 EUR. Сума в евро = сума във валута / курс.
import type { PGlite } from "@electric-sql/pglite";

type Q = Pick<PGlite, "query">;

export const CURRENCIES: [string, string][] = [
  ["EUR", "Евро"], ["USD", "Щатски долар"], ["GBP", "Британска лира"], ["CHF", "Швейцарски франк"], ["RON", "Румънска лея"],
  ["TRY", "Турска лира"], ["PLN", "Полска злота"], ["CZK", "Чешка крона"], ["HUF", "Унгарски форинт"], ["SEK", "Шведска крона"],
  ["DKK", "Датска крона"], ["NOK", "Норвежка крона"], ["JPY", "Японска йена"], ["CNY", "Китайски юан"], ["CAD", "Канадски долар"], ["AUD", "Австралийски долар"],
  ["BGN", "Български лев (стар, 1,95583 за 1 €)"],
];
/** Фиксиран курс на лева: от 01.01.2026 г. основната валута е еврото, левът е чужда валута с неизменен курс. */
export const BGN_RATE = 1.95583;
export const ccyName = (c: string) => CURRENCIES.find((x) => x[0] === c)?.[1] ?? c;

export const ECB_DAILY = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
export const ECB_90D = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";

/** Чете XML на ЕЦБ: <Cube time="2026-11-27"><Cube currency="USD" rate="1.08"/>... */
export function parseEcb(xml: string): { date: string; ccy: string; rate: number }[] {
  const out: { date: string; ccy: string; rate: number }[] = [];
  const dayRe = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>([\s\S]*?)<\/Cube>/g;
  let m: RegExpExecArray | null;
  while ((m = dayRe.exec(xml))) {
    const rateRe = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]\s*\/>/g;
    let r: RegExpExecArray | null;
    while ((r = rateRe.exec(m[2]))) out.push({ date: m[1], ccy: r[1], rate: Number(r[2]) });
  }
  return out;
}

/** Тегли курсовете от ЕЦБ и ги записва. Връща брой записани курсове. */
export async function fetchEcb(pg: Q, history = false) {
  const res = await fetch(history ? ECB_90D : ECB_DAILY, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`ЕЦБ отговори с ${res.status}`);
  const list = parseEcb(await res.text());
  if (!list.length) throw new Error("Не намерихме курсове във файла на ЕЦБ.");
  for (const x of list)
    await pg.query("insert into fx_rates (date, ccy, rate, source) values ($1,$2,$3,'ЕЦБ') on conflict (date, ccy) do update set rate=excluded.rate, source=excluded.source where fx_rates.source='ЕЦБ'", [x.date, x.ccy, x.rate]);
  return list.length;
}

/** Последният известен курс към дата (включително) — за почивни дни важи курсът от предходния работен ден. */
export async function rateOn(pg: Q, date: string, ccy: string): Promise<{ rate: number; date: string } | null> {
  if (ccy === "EUR") return { rate: 1, date };
  if (ccy === "BGN") return { rate: BGN_RATE, date };
  const r = (await pg.query<{ rate: string; date: string }>("select rate::text, date::text from fx_rates where ccy=$1 and date <= $2 order by date desc limit 1", [ccy, date])).rows[0];
  return r ? { rate: Number(r.rate), date: r.date } : null;
}

export async function latestRates(pg: Q): Promise<Record<string, { rate: number; date: string }>> {
  const { rows } = await pg.query<{ ccy: string; rate: string; date: string }>("select distinct on (ccy) ccy, rate::text, date::text from fx_rates order by ccy, date desc");
  return Object.fromEntries(rows.map((r) => [r.ccy, { rate: Number(r.rate), date: r.date }]));
}

/** Сума във валута (центове) -> евро (центове). */
export const toEur = (cur: number, rate: number) => Math.round(cur / rate);
export const fmtCur = (cents: number, ccy: string) =>
  `${(cents / 100).toLocaleString("bg-BG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${ccy}`;
export const fmtRate = (r: number) => r.toLocaleString("bg-BG", { maximumFractionDigits: 6 });

export type OpenFx = { id: number; kind: "out" | "in"; number: string; party: string; date: string; currency: string; fx_rate: number; cur_total: number; total: number; paid: number; reval: number;
  /** Неплатена част във валута и балансова стойност в евро (с предишните преоценки). */
  openCur: number; book: number };

/** Неплатени фактури във валута към дата. */
export async function openFxInvoices(pg: Q, date: string): Promise<OpenFx[]> {
  const { rows } = await pg.query<{ id: number; kind: "out" | "in"; number: string; party: string; date: string; currency: string; fx_rate: string; cur_total: number; total: number; paid: number; reval: number }>(`
    select i.id, i.kind, i.number, p.name party, i.date::text, i.currency, i.fx_rate::text, i.cur_total, (i.net+i.vat)::int total,
      coalesce((select sum(amount) from payments x where x.invoice_id=i.id and x.date <= $1),0)::int paid,
      coalesce((select sum(l.diff) from fx_reval_lines l join fx_reval r on r.id=l.reval_id where l.invoice_id=i.id and r.date <= $1),0)::int reval
    from invoices i join parties p on p.id=i.party_id
    where i.annulled_at is null and i.currency<>'EUR' and i.cur_total is not null and i.date <= $1 order by i.date, i.id`, [date]);
  return rows.map((r) => {
    const rate = Number(r.fx_rate);
    const paidShare = r.total ? Math.min(1, r.paid / r.total) : 1; // плащанията са в евро по историческия курс
    const openCur = Math.round(r.cur_total * (1 - paidShare));
    return { ...r, fx_rate: rate, openCur, book: r.total - r.paid + r.reval };
  }).filter((r) => r.openCur > 0 && r.book > 0);
}
