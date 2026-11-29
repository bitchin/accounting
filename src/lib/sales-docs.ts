// Търговски документи без счетоводен ефект: оферта, проформа фактура, поръчка и стокова разписка.
// Те подготвят сделката. Фактурата (счетоводният документ) се прави от тях с един бутон.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { calcLines, type LineIn } from "./invoice-lines.ts";

type Q = PGlite | Transaction;

export type DocKind = "offer" | "proforma" | "order" | "receipt";
export const DOC_KINDS: Record<DocKind, { label: string; plural: string; prefix: string; hint: string; prices: boolean; statuses: string[] }> = {
  offer: { label: "Оферта", plural: "Оферти", prefix: "ОФ", prices: true, statuses: ["чака отговор", "приета", "отхвърлена"], hint: "Предложение към клиент с цени и срок на валидност. Не е счетоводен документ." },
  proforma: { label: "Проформа фактура", plural: "Проформа фактури", prefix: "ПФ", prices: true, statuses: ["чака плащане", "платена"], hint: "Документ за авансово плащане преди сделката. Не е данъчен документ и не влиза в ДДС. След плащането издайте фактура." },
  order: { label: "Поръчка", plural: "Поръчки", prefix: "ПР", prices: true, statuses: ["нова", "в изпълнение", "изпълнена", "отказана"], hint: "Потвърдена от клиента поръчка. От нея правите фактура и изписване от склада." },
  receipt: { label: "Стокова разписка", plural: "Стокови разписки", prefix: "СР", prices: false, statuses: ["предадена"], hint: "Документ за предадена стока. Клиентът подписва, че е получил. Не е счетоводен документ." },
};
export const KIND_ORDER: DocKind[] = ["offer", "order", "proforma", "receipt"];

export const SALES_DOCS_DDL = `
create table if not exists sales_docs (id serial primary key, kind text not null, number text not null, party_id int not null references parties(id), date date not null,
  valid_until date, status text not null default '', note text, invoice_id int, created_at timestamptz default now());
create table if not exists sales_doc_lines (id serial primary key, doc_id int not null references sales_docs(id) on delete cascade, pos int not null, description text not null,
  unit text not null default 'бр.', qty numeric not null default 1, price int not null default 0, vat_rate int not null default 20, discount_pct numeric not null default 0, item_id int);
`;
const ready = new WeakSet<object>();
export async function ensureSalesDocs(pg: Q) {
  if (ready.has(pg)) return;
  await pg.exec(SALES_DOCS_DDL);
  ready.add(pg);
}

export type SalesDoc = { id: number; kind: DocKind; number: string; party_id: number; party: string; date: string; valid_until: string | null; status: string; note: string | null; invoice_id: number | null;
  net: number; vat: number };
export type SalesDocLine = { id: number; pos: number; description: string; unit: string; qty: number; price: number; vat_rate: number; discount_pct: number; item_id: number | null };

export function totals(lines: Pick<SalesDocLine, "qty" | "price" | "vat_rate" | "discount_pct" | "description" | "unit">[]) {
  const l: LineIn[] = lines.map((x) => ({ description: x.description, unit: x.unit, qty: Number(x.qty), price: x.price, vat_rate: x.vat_rate, vat_reason: x.vat_rate === 0 ? "other0" : null, category: "", discount: Number(x.discount_pct) }));
  const c = calcLines(l);
  return { lines: c, net: c.reduce((s, x) => s + x.net, 0), vat: c.reduce((s, x) => s + x.vat, 0) };
}

export async function nextDocNo(pg: Q, kind: DocKind): Promise<string> {
  const n = Number((await pg.query<{ n: number }>("select count(*)::int n from sales_docs where kind=$1", [kind])).rows[0].n) + 1;
  let no = `${DOC_KINDS[kind].prefix}-${String(n).padStart(4, "0")}`;
  while ((await pg.query("select 1 from sales_docs where kind=$1 and number=$2", [kind, no])).rows.length) no = `${DOC_KINDS[kind].prefix}-${String(Number(no.split("-")[1]) + 1).padStart(4, "0")}`;
  return no;
}

export async function listSalesDocs(pg: Q, kind?: DocKind, id?: number): Promise<SalesDoc[]> {
  await ensureSalesDocs(pg);
  const rows = (await pg.query<Omit<SalesDoc, "net" | "vat">>(
    `select d.id, d.kind, d.number, d.party_id, p.name party, d.date::text, d.valid_until::text, d.status, d.note, d.invoice_id
     from sales_docs d join parties p on p.id=d.party_id where ($1::text is null or d.kind=$1) and ($2::int is null or d.id=$2) order by d.date desc, d.id desc`, [kind ?? null, id ?? null])).rows;
  const out: SalesDoc[] = [];
  for (const r of rows) {
    const t = totals(await docLines(pg, r.id));
    out.push({ ...r, net: t.net, vat: t.vat });
  }
  return out;
}

export async function docLines(pg: Q, docId: number): Promise<SalesDocLine[]> {
  return (await pg.query<SalesDocLine>("select id, pos, description, unit, qty::float8 qty, price, vat_rate, discount_pct::float8 discount_pct, item_id from sales_doc_lines where doc_id=$1 order by pos, id", [docId])).rows;
}
