import { amount } from "@/lib/format";
import Link from "next/link";
import { FileCode2, FileUp, KeyRound, Mail } from "lucide-react";
import { Badge, Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { db } from "@/lib/db";
import { ensureEinvoice, inboxList, type InboxRow } from "@/lib/einvoice-db";
import { deleteInboxItem, uploadEinvoices } from "@/lib/einvoice-actions";
import { money, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS: Record<InboxRow["status"], { label: string; tone: "amber" | "green" | "slate" }> = { new: { label: "Чака преглед", tone: "amber" }, imported: { label: "Записана", tone: "green" }, rejected: { label: "Отказана", tone: "slate" } };
const DOC: Record<string, string> = { invoice: "Фактура", credit: "Кредитно известие", debit: "Дебитно известие" };

export default async function Einvoices({ searchParams }: { searchParams: Promise<{ tab?: string; err?: string; msg?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === "in" ? "in" : "out";
  const pg = await db();
  await ensureEinvoice(pg);
  const inbox = await inboxList(pg);
  const waiting = inbox.filter((r) => r.status === "new").length;
  const out = (await pg.query<{ id: number; number: string; date: string; doc_type: string; party: string; total: number; sent_at: string | null; sent_to: string | null; source: string | null }>(`
    select i.id, i.number, i.date::text, i.doc_type, p.name party, i.net + i.vat total, to_char(i.einv_sent_at, 'YYYY-MM-DD') sent_at, i.einv_sent_to sent_to, i.source
    from invoices i join parties p on p.id=i.party_id where i.kind='out' and i.annulled_at is null order by i.date desc, i.id desc limit 200`)).rows;
  const tabCls = (on: boolean) => cx("rounded-xl px-4 py-2 text-sm font-semibold", on ? "bg-emerald-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50");
  return (
    <>
      <PageHeader title="Електронни фактури" subtitle="Изпращане и получаване на фактури като XML по европейския стандарт EN 16931 (UBL и CII, Peppol)"
        action={<Link href="/settings/api" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><KeyRound size={18} />API за външни системи</Link>} />
      <Notice err={sp.err} ok={sp.msg} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Link href="/einvoices" className={tabCls(tab === "out")}>Издадени</Link>
        <Link href="/einvoices?tab=in" className={tabCls(tab === "in")}>Получени{waiting > 0 && <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 text-xs text-amber-950">{waiting}</span>}</Link>
      </div>
      {tab === "out" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
          <Card className="divide-y divide-slate-100">
            {out.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма издадени фактури.</p>}
            {out.map((i) => {
              const a: RowAction[] = [
                { label: "Отвори и изпрати", href: `/invoices/${i.id}#einvoice`, icon: "send", primary: true },
                { label: "Изтегли XML", href: `/invoices/${i.id}/ubl`, icon: "download", external: true },
                { label: "XML с вграден PDF", href: `/invoices/${i.id}/ubl?pdf=1`, icon: "pdf", external: true },
              ];
              return (
                <div key={i.id} className="flex items-center gap-3 px-4 py-3">
                  <Link href={`/invoices/${i.id}#einvoice`} className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{i.party}</p>
                      <p className="truncate text-sm text-slate-500">{DOC[i.doc_type] ?? "Фактура"} {i.number} · {shortDate(i.date)}{i.source?.startsWith("API") ? " · от API" : ""}</p>
                    </div>
                    <div className="hidden sm:block">{i.sent_at ? <Badge tone="green"><Mail size={12} />изпратена {shortDate(i.sent_at)}</Badge> : <Badge tone="slate">неизпратена</Badge>}</div>
                    <p className="font-semibold tabular-nums">{money(i.total)}</p>
                  </Link>
                  <RowMenu actions={a} label={`Действия за ${i.number}`} slots={1} />
                </div>
              );
            })}
          </Card>
          <Explain title="Какво е електронна фактура">
            Това е фактурата като XML файл с точно определени полета. Програмата на клиента я чете сама: не се преписва и няма грешки при въвеждане. Отворете фактура и натиснете „Изпрати“: клиентът получава XML и PDF по имейл. Преди изпращане програмата проверява фактурата по правилата на стандарта и ви казва, ако нещо липсва (напр. ДДС номер или имейл на клиента). В България е-фактурите още не са задължителни; когато станат, файлът е същият, а се изпраща през доставчик на мрежата Peppol.
          </Explain>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
          <div className="space-y-4">
            <Card className="p-5">
              <form action={uploadEinvoices} className="space-y-3">
                <label className="block text-sm font-medium">Файлове от доставчици (XML или PDF с вграден XML)
                  <input type="file" name="file" multiple accept=".xml,.pdf,application/xml,text/xml,application/pdf" required className="mt-1.5 block w-full rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:font-semibold file:text-emerald-800" />
                </label>
                <button className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"><FileUp size={18} />Качи и прегледай</button>
              </form>
            </Card>
            <Card className="divide-y divide-slate-100">
              {inbox.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма получени е-фактури. Качете файл или ги изпращайте автоматично през API.</p>}
              {inbox.map((r) => {
                const st = STATUS[r.status];
                const a: RowAction[] = [{ label: r.status === "new" ? "Прегледай и запиши" : "Отвори", href: `/einvoices/in/${r.id}`, icon: r.status === "new" ? "ok" : "view", primary: true }];
                if (r.invoice_id) a.push({ label: "Покупката в програмата", href: `/invoices/${r.invoice_id}`, icon: "doc" });
                if (r.status !== "imported") a.push({ label: "Изтрий", action: deleteInboxItem, fields: { id: r.id }, danger: true, confirm: "Файлът ще се изтрие от получените. Покупка не е записана." });
                return (
                  <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                    <Link href={`/einvoices/in/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <FileCode2 size={20} className="shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{r.seller_name ?? r.filename ?? "Е-фактура"}</p>
                        <p className="truncate text-sm text-slate-500">{DOC[r.doc_type ?? "invoice"]} {r.number ?? "—"}{r.doc_date ? ` · ${shortDate(r.doc_date)}` : ""} · {r.format} · {r.source}</p>
                      </div>
                      <div className="hidden sm:block"><Badge tone={st.tone}>{st.label}</Badge></div>
                      <p className="font-semibold tabular-nums">{r.total != null ? (r.currency && r.currency !== "EUR" ? `${amount(r.total)} ${r.currency}` : money(r.total)) : "—"}</p>
                    </Link>
                    <RowMenu actions={a} label={`Действия за ${r.number ?? r.id}`} slots={1} />
                  </div>
                );
              })}
            </Card>
          </div>
          <Explain title="Какво става">
            Качете XML файла, който сте получили от доставчик (UBL, Peppol, XRechnung или CII), или PDF с вградена е-фактура (Factur-X, ZUGFeRD). Програмата прочита доставчика, номера, датата и всеки ред, проверява сумите и дали фактурата е за вашата фирма. Нищо не се осчетоводява, докато не прегледате и натиснете „Запиши като покупка“. Външни системи могат да пращат фактури тук автоматично през API.
          </Explain>
        </div>
      )}
    </>
  );
}
