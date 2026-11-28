import Link from "next/link";
import { FileText, Plus, Search } from "lucide-react";
import { ButtonLink, Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { listGenerated, listTemplates } from "@/lib/templates-db";
import { CATEGORIES, freeFields } from "@/lib/templates";
import { input } from "@/lib/styles";
import { shortDate } from "@/lib/format";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { deleteGenerated, deleteTemplate } from "@/lib/template-actions";

export const dynamic = "force-dynamic";

export default async function Documents({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; deleted?: string; employee?: string }> }) {
  const sp = await searchParams;
  const forEmp = sp.employee ? `?employee=${Number(sp.employee)}` : "";
  const tab = sp.tab === "saved" ? "saved" : "templates";
  const q = (sp.q ?? "").trim().toLowerCase();
  const [all, saved] = await Promise.all([listTemplates(), listGenerated()]);
  const list = q ? all.filter((t) => (t.name + " " + t.category).toLowerCase().includes(q)) : all;
  const savedList = q ? saved.filter((d) => (d.name + " " + (d.employee ?? "")).toLowerCase().includes(q)) : saved;
  const cats = [...CATEGORIES, ...new Set(list.map((t) => t.category).filter((c) => !(CATEGORIES as readonly string[]).includes(c)))];
  return (
    <>
      <PageHeader title="Документи" subtitle="Договори, заповеди, характеристики и свободни документи по шаблон" action={<ButtonLink href="/documents/new"><Plus size={18} />Нов шаблон</ButtonLink>} />
      <Notice ok={sp.deleted && "Изтрито."} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/60 p-1">
          {([["templates", "Шаблони"], ["saved", `Попълнени (${saved.length})`]] as const).map(([k, l]) => (
            <Link key={k} href={`/documents?tab=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={cx("rounded-lg px-4 py-2 text-sm font-medium transition", tab === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</Link>
          ))}
        </div>
        <form className="relative min-w-0 flex-1 sm:max-w-xs">
          <input type="hidden" name="tab" value={tab} />{sp.employee && <input type="hidden" name="employee" value={sp.employee} />}
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input name="q" defaultValue={sp.q} placeholder="Търси…" className={input + " h-11 pl-9"} />
        </form>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          {tab === "templates" ? cats.map((c) => {
            const items = list.filter((t) => t.category === c);
            if (!items.length) return null;
            return (
              <section key={c}>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{c}</h2>
                <Card className="divide-y divide-slate-100">
                  {items.map((t) => (
                    <div key={t.id} className="flex items-center gap-3 p-4 md:px-5">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><FileText size={18} /></span>
                      <Link href={`/documents/${t.id}/fill${forEmp}`} className="min-w-0 flex-1">
                        <p className="truncate font-medium hover:underline">{t.name}</p>
                        <p className="truncate text-sm text-slate-500">{t.builtin_key ? "Вграден шаблон" : "Ваш шаблон"} · {freeFields(t.body).length} полета за попълване</p>
                      </Link>
                      <RowMenu label={`Действия за ${t.name}`} actions={[
                        { label: "Попълни", href: `/documents/${t.id}/fill${forEmp}`, icon: "doc", primary: true },
                        { label: "Редактирай шаблона", href: `/documents/${t.id}/edit`, icon: "edit", primary: true },
                        ...(t.builtin_key ? [] : [{ label: "Изтрий шаблона", action: deleteTemplate, fields: { id: t.id }, danger: true, confirm: `Шаблонът „${t.name}“ ще се изтрие.` } as RowAction]),
                      ]} />
                    </div>
                  ))}
                </Card>
              </section>
            );
          }) : (
            <Card className="divide-y divide-slate-100">
              {savedList.length === 0 && <p className="p-5 text-sm text-slate-500">Още няма запазени документи. Попълнете шаблон и натиснете „Запази“.</p>}
              {savedList.map((d) => (
                <div key={d.id} className="flex items-center gap-2 pr-3 transition hover:bg-slate-50/70 md:pr-4">
                <Link href={`/documents/saved/${d.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 md:px-5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><FileText size={18} /></span>
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{d.name}</p><p className="truncate text-sm text-slate-500">{d.employee ?? "без служител"} · {shortDate(d.created_at)} {d.created_at.slice(0, 4)}</p></div>
                </Link>
                <RowMenu label={`Действия за ${d.name}`} actions={[
                  { label: "Отвори и печат / PDF", href: `/documents/saved/${d.id}`, icon: "print", primary: true },
                  { label: "Изтрий", action: deleteGenerated, fields: { id: d.id }, danger: true, confirm: "Документът ще се изтрие от архива." },
                ]} />
                </div>
              ))}
            </Card>
          )}
          {tab === "templates" && list.length === 0 && <Card className="p-5 text-sm text-slate-500">Няма шаблони, които да отговарят на търсенето.</Card>}
        </div>
        <Explain title="Как работят шаблоните">
          Изберете шаблон и натиснете „Попълни“. Данните за фирмата и служителя се попълват сами, а останалите полета въвеждате вие. Виждате документа както ще се отпечата и можете да го запазите като PDF. Можете да промените всеки шаблон или да създадете свой. Текстовете са примерни и е добре да се прегледат от юрист или счетоводител.
        </Explain>
      </div>
    </>
  );
}
