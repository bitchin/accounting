"use client";
import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { reportError } from "@/components/ErrorReporter";
import { userMessage } from "@/lib/user-error";
import LinkedText from "@/components/LinkedText";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const msg = userMessage(error.digest);
  useEffect(() => { if (!msg) reportError(error, error.digest); }, [error, msg]);
  // грешка с ясно обяснение (заключен период, липса на права): без „Нещо се обърка“
  if (msg) return (
    <div className="mx-auto max-w-md py-16 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-600"><AlertTriangle /></span>
      <h1 className="mt-4 text-xl font-semibold">Действието не е изпълнено</h1>
      <p className="mt-3 text-sm leading-relaxed text-slate-700"><LinkedText text={msg} /></p>
      <div className="mt-6 flex justify-center gap-3">
        <button onClick={() => history.back()} className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Назад</button>
        <Link href="/" className="inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Към началото</Link>
      </div>
    </div>
  );
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-rose-50 text-rose-600"><AlertTriangle /></span>
      <h1 className="mt-4 text-xl font-semibold">Нещо се обърка</h1>
      <p className="mt-2 text-sm text-slate-600">Грешката е записана в дневника. Данните ви не са засегнати.</p>
      <p className="mt-3 rounded-lg bg-slate-100 p-2 font-mono text-xs text-slate-600">{error.message || error.digest}</p>
      <div className="mt-6 flex justify-center gap-3">
        <button onClick={reset} className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">Опитай пак</button>
        <Link href="/" className="inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Към началото</Link>
      </div>
    </div>
  );
}
