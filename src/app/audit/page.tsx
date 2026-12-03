import { money } from "@/lib/format";
import Link from "next/link";
import { Card, Explain, PageHeader } from "@/components/ui";
import { input } from "@/lib/styles";
import { currentRole } from "@/lib/access";
import { atLeast } from "@/lib/auth";
import { db } from "@/lib/db";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

const ACTIONS: Record<string, string> = { create: "Създаване", update: "Промяна", delete: "Изтриване", post: "Осчетоводяване", unpost: "Отмяна на записи", approve: "Одобряване", unapprove: "Отмяна на одобряване", close: "Приключване", reopen: "Отваряне", lock: "Заключване", unlock: "Отключване", restore: "Възстановяване от архив", download: "Сваляне на архив" };
const ENTITIES: Record<string, string> = { invoice: "Фактура", payment: "Плащане", employee: "Служител", payroll: "Заплати", vat: "ДДС месец", vat_close: "ДДС приключване", year: "Година", yearclose: "Годишно приключване", period: "Период", company: "Фирма", backup: "Архив", manual: "Ръчен запис", opening: "Начални салда", civil: "Граждански договор", asset: "Актив", depreciation: "Амортизация" };
const LINK: Record<string, (id: string) => string> = { invoice: (id) => `/invoices/${id}`, payment: (id) => `/bank/${id}`, employee: (id) => `/employees/${id}`, manual: (id) => `/ledger/entry/${id}` };
const PAGE = 100;
const dmy = (d: unknown) => String(d).slice(0, 10).split("-").reverse().join(".");

type Row = { id: number; at: string; user: string; action: string; entity: string; entity_id: string | null; details: Record<string, unknown> | null };
type SP = { user?: string; action?: string; entity?: string; from?: string; to?: string; page?: string };

export default async function Audit({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { role } = await currentRole();
  if (!atLeast(role, "accountant")) return (<><PageHeader title="Дневник на действията" /><Card className="p-5 text-sm text-slate-600">Дневникът е достъпен за счетоводителя и собственика.</Card></>);
  const pg = await db();
  const where: string[] = [], args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
  if (sp.user) add(`"user" = ?`, sp.user);
  if (sp.action) add("action = ?", sp.action);
  if (sp.entity) add("entity = ?", sp.entity);
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "")) add("at >= ?::date", sp.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "")) add("at < ?::date + 1", sp.to);
  const page = Math.max(0, Math.floor(Number(sp.page)) || 0);
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const [{ rows }, users, ents] = await Promise.all([
    pg.query<Row>(`select id, at::text, "user", action, entity, entity_id, details from audit_log ${w} order by at desc, id desc limit ${PAGE + 1} offset ${page * PAGE}`, args),
    pg.query<{ u: string }>(`select distinct "user" u from audit_log order by 1`),
    pg.query<{ e: string }>(`select distinct entity e from audit_log order by 1`),
  ]);
  const more = rows.length > PAGE;
  const qs = (p: number) => new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "page")), page: String(p) }).toString();
  return (
    <>
      <PageHeader title="Дневник на действията" subtitle="Кой какво е въвел, променил или изтрил в тази фирма" />
      <Card className="mb-4 p-4">
        <form className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <select name="user" defaultValue={sp.user ?? ""} aria-label="Потребител" className={input + " col-span-2 h-11 md:col-span-1"}><option value="">Всички хора</option>{users.rows.map((r) => <option key={r.u} value={r.u}>{r.u}</option>)}</select>
          <select name="action" defaultValue={sp.action ?? ""} aria-label="Действие" className={input + " h-11"}><option value="">Всички действия</option>{Object.entries(ACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select name="entity" defaultValue={sp.entity ?? ""} aria-label="Вид" className={input + " h-11"}><option value="">Всичко</option>{ents.rows.map((r) => <option key={r.e} value={r.e}>{ENTITIES[r.e] ?? r.e}</option>)}</select>
          <DateInput name="from" defaultValue={sp.from} aria-label="От дата" className={input + " h-11"} />
          <DateInput name="to" defaultValue={sp.to} aria-label="До дата" className={input + " h-11"} />
          <button className="col-span-2 h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 md:col-span-1">Филтрирай</button>
        </form>
      </Card>
      <Card className="divide-y divide-slate-100">
        {rows.length === 0 && <p className="p-5 text-sm text-slate-500">Няма записи.</p>}
        {rows.slice(0, PAGE).map((r) => {
          const href = r.entity_id && LINK[r.entity]?.(r.entity_id);
          const d = r.details ?? {};
          const text = [d.number, d.name, d.description, d.date && dmy(d.date), typeof d.amount === "number" && money(d.amount), d.locked_until && `до ${dmy(d.locked_until)}`, d.file].filter(Boolean).map(String).join(" · ");
          return (
            <div key={r.id} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:gap-4 md:px-5">
              <span className="w-36 shrink-0 text-xs tabular-nums text-slate-500">{new Date(r.at).toLocaleString("bg-BG", { dateStyle: "short", timeStyle: "short" })}</span>
              <span className="min-w-0 flex-1 text-sm">
                <b className="font-medium">{ACTIONS[r.action] ?? r.action}</b>: {ENTITIES[r.entity] ?? r.entity}{r.entity_id && (href ? <> <Link href={href} className="text-emerald-700 hover:underline">№{r.entity_id}</Link></> : ` ${r.entity_id}`)}
                {text && <span className="block truncate text-slate-500">{text}</span>}
              </span>
              <span className="shrink-0 text-sm text-slate-600">{r.user}</span>
            </div>
          );
        })}
      </Card>
      <div className="mt-4 flex justify-between">
        {page > 0 ? <Link href={`/audit?${qs(page - 1)}`} className="text-sm font-medium text-emerald-700">По-нови</Link> : <span />}
        {more && <Link href={`/audit?${qs(page + 1)}`} className="text-sm font-medium text-emerald-700">По-стари</Link>}
      </div>
      <div className="mt-6"><Explain title="Какво се записва">Всяко осчетоводяване и отмяна, създаване, промяна и изтриване на фактури, плащания и служители, одобряване на заплати, приключване на ДДС и година, заключване на периода и архивите.</Explain></div>
    </>
  );
}
