import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getCompany } from "@/lib/queries";
import { getTemplate } from "@/lib/templates-db";
import { deleteTemplate, duplicateTemplate, resetTemplate } from "@/lib/template-actions";
import TemplateEditor from "../../TemplateEditor";

export const dynamic = "force-dynamic";

export default async function EditTemplate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; reset?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [t, company] = await Promise.all([getTemplate(Number(id)), getCompany()]);
  if (!t) notFound();
  const side = (
    <Card className="space-y-3 p-5">
      <form action={duplicateTemplate}><input type="hidden" name="id" value={t.id} />
        <button className="h-10 w-full rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Направи копие</button></form>
      {t.builtin_key
        ? <ConfirmDelete action={resetTemplate} fields={{ id: t.id }} label="Върни първоначалния текст" warning="Промените ви ще се загубят." />
        : <ConfirmDelete action={deleteTemplate} fields={{ id: t.id }} label="Изтрий шаблона" warning="Шаблонът ще се изтрие." />}
    </Card>
  );
  return <TemplateEditor key={t.updated_at} t={{ id: t.id, name: t.name, category: t.category, body: t.body, builtin: !!t.builtin_key }} company={company} err={sp.err} ok={sp.reset ? "Шаблонът е върнат към първоначалния текст." : undefined} side={side} />;
}
