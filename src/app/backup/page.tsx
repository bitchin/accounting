import { Archive, Download, Upload } from "lucide-react";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import { input } from "@/lib/styles";
import { currentRole } from "@/lib/access";
import { atLeast } from "@/lib/auth";
import { backupStatus, KEEP_DAILY, listBackups } from "@/lib/backup";
import { listCompanies } from "@/lib/db";

export const dynamic = "force-dynamic";
const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const when = (iso: string) => new Date(iso).toLocaleString("bg-BG", { dateStyle: "medium", timeStyle: "short" });

export default async function Backup({ searchParams }: { searchParams: Promise<{ err?: string; restored?: string }> }) {
  const sp = await searchParams;
  const { role, companyId } = await currentRole();
  const name = listCompanies().find((c) => c.id === companyId)?.name || companyId;
  if (!atLeast(role, "accountant")) return (<><PageHeader title="Архив" /><Card className="p-5 text-sm text-slate-600">Архивите са достъпни за счетоводителя и собственика.</Card></>);
  const files = listBackups(companyId);
  const st = backupStatus(), encrypted = !!process.env.BACKUP_KEY;
  return (
    <>
      <PageHeader title="Архив и възстановяване" subtitle={`Архив на базата на „${name}“`} />
      <Notice err={sp.err} ok={sp.restored && "Данните са възстановени от архива. Копие на предишните данни е запазено в списъка по-долу (before-restore)."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Download size={18} />Свали копие сега</h2>
            <p className="mt-1 text-sm text-slate-500">Файлът съдържа базата на фирмата: фактури, плащания, служители, заплати и счетоводни записи.</p>
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Архивът не включва прикачените и входящите файлове, потребителите и общите настройки. За пълно възстановяване архивирайте отделно цялата папка с данни или сървърния том и проверявайте възстановяването.</p>
            <a href="/api/backup" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Download size={18} />Свали архив</a>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Archive size={18} />Автоматични архиви</h2>
            <p className="mt-1 text-sm text-slate-500">Правят се сами всяка нощ за всички фирми, дори никой да не отваря програмата. Пазят се последните {KEEP_DAILY}.</p>
            {st && <p className={`mt-2 text-sm ${st.failed.length ? "text-rose-700" : "text-slate-600"}`}>Последна проверка: {when(st.at)}{st.failed.length ? ` · неуспешни: ${st.failed.length} фирми` : " · всичко е наред"}</p>}
            {!encrypted && <p className="mt-2 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">Архивите не са криптирани. Задайте BACKUP_KEY (парола за архивите) в настройките на сървъра и я запазете на сигурно място: без нея архивът не може да се отвори.</p>}
            {files.length === 0 ? <p className="mt-3 text-sm text-slate-500">Още няма запазени архиви.</p> : (
              <ul className="mt-3 divide-y divide-slate-100">
                {files.map((f) => (
                  <li key={f.name} className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{f.name.startsWith("before-restore") ? "Преди възстановяване" : f.name.replace(".tar.gz", "")}</span><span className="block text-xs text-slate-500">{when(f.at)} · {size(f.size)}</span></span>
                    <a href={`/api/backup?file=${encodeURIComponent(f.name)}`} aria-label={`Свали ${f.name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"><Download size={17} /></a>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {role === "owner" && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><Upload size={18} />Възстанови от архив</h2>
              <p className="mt-1 text-sm text-slate-500">Базата на „{name}“ ще бъде заменена с тази от файла. Прикачените и входящите файлове не се възстановяват от този архив. Програмата първо прави копие на текущата база.</p>
              <form action="/api/backup/restore" method="post" encType="multipart/form-data" className="mt-4 space-y-3">
                <input type="file" name="file" accept=".gz,.tgz,application/gzip" required className={input + " py-2.5 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm"} />
                <label className="flex items-start gap-2 text-sm text-rose-900"><input type="checkbox" name="confirm" required className="mt-0.5 h-5 w-5 shrink-0" />Разбирам, че текущите данни ще бъдат заменени.</label>
                <button className="h-11 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700">Възстанови</button>
              </form>
            </Card>
          )}
        </div>
        <Explain title="Защо архив">
          Архивите на сървъра не помагат, ако се повреди самият сървър. Пазете копие и на друго място: от компютъра пуснете tools/pull-backups.sh (сваля всички архиви) или сваляйте файл оттук поне веднъж месечно. Автоматичните архиви са в папката с данни: backups/{companyId}.
        </Explain>
      </div>
    </>
  );
}
