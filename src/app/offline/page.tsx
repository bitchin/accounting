import { WifiOff } from "lucide-react";
import { Go } from "@/components/LinkedText";

export const dynamic = "force-static";

export default function Offline() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-600"><WifiOff size={26} /></span>
      <h1 className="mt-4 text-xl font-semibold">Няма връзка с интернет</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">Страниците, които сте отваряли наскоро, се виждат и без връзка, но може да не са актуални. Въвеждането на фактури, плащания и заплати изисква връзка.</p>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">Снимки на бележки можете да правите и сега от „<Go href="/inbox">Документи за счетоводителя</Go>“: те ще се изпратят сами, когато връзката се появи.</p>
      <a href="/inbox" className="mt-6 inline-flex h-11 items-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white">Снимай бележка</a>
    </div>
  );
}
