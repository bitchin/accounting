import { notFound } from "next/navigation";
import PrintSheet from "@/components/PrintSheet";
import DocText from "@/components/DocText";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getGenerated } from "@/lib/templates-db";
import { deleteGenerated } from "@/lib/template-actions";

export const dynamic = "force-dynamic";

export default async function Saved({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const d = await getGenerated(Number(id));
  if (!d) notFound();
  return (
    <>
      <div className="print:hidden"><Notice ok={sp.new && "Документът е запазен в архива."} /></div>
      <PrintSheet back={d.employee_id ? `/employees/${d.employee_id}` : "/documents?tab=saved"} backLabel={d.employee ?? "Попълнени документи"}
        actions={<ConfirmDelete action={deleteGenerated} fields={{ id: d.id }} label="Изтрий" warning="Изтриване от архива?" />}>
        <DocText text={d.body} />
      </PrintSheet>
    </>
  );
}
