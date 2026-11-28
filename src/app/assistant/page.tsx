import { aiConfig, keyFor } from "@/lib/ai/config";
import { PageHeader } from "@/components/ui";
import Chat from "./Chat";

export const dynamic = "force-dynamic";

export default function AssistantPage() {
  const cfg = aiConfig(); const ready = !!keyFor(cfg, cfg.assistant);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Асистент" subtitle="Въпроси за парите, фактурите, ДДС, заплатите и сроковете, на нормален език" />
      {!ready && <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">Асистентът има нужда от ключ за изкуствения интелект (Claude или OpenAI). Въведете го в Данни за фирмата → Изкуствен интелект.</p>}
      <Chat />
      <p className="mt-3 text-xs text-slate-500">Разговорът не се записва. Отговорите са помощни; важни данъчни решения проверявайте със счетоводител.</p>
    </div>
  );
}
