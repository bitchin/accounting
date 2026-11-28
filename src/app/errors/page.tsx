import { CheckCircle2 } from "lucide-react";
import { Badge, Card, PageHeader } from "@/components/ui";
import { readErrors, LOG_FILE } from "@/lib/errlog";

export const dynamic = "force-dynamic";

export default function Errors() {
  const list = readErrors(100);
  return (
    <>
      <PageHeader title="Грешки" subtitle="Последните грешки в програмата. Помагат да ги оправим." />
      {list.length === 0 ? (
        <Card className="flex items-center gap-3 p-5 text-sm text-slate-700"><CheckCircle2 className="text-emerald-600" size={20} />Няма записани грешки.</Card>
      ) : (
        <Card className="divide-y divide-slate-100">
          {list.map((e, i) => (
            <details key={i} className="group p-4 md:px-5">
              <summary className="flex cursor-pointer list-none items-start gap-3">
                <Badge tone={e.source.startsWith("browser") ? "sky" : "red"}>{e.source.startsWith("browser") ? "браузър" : "сървър"}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-medium">{e.message}</span>
                  <span className="block text-xs text-slate-500">{new Date(e.time).toLocaleString("bg-BG")}{e.url ? ` · ${e.url}` : ""}</span>
                </span>
              </summary>
              {e.stack && <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{e.stack}</pre>}
            </details>
          ))}
        </Card>
      )}
      <p className="mt-4 text-xs text-slate-500">Файл: {LOG_FILE}</p>
    </>
  );
}
