import fs from "node:fs";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Download, ShieldCheck } from "lucide-react";
import { Card, Explain, PageHeader, cx } from "@/components/ui";
import Notice from "@/components/Notice";
import { activeCompanyId, db } from "@/lib/db";
import { authDisabled } from "@/lib/auth";
import { backupKey } from "@/lib/crypto-box";
import { listBackups } from "@/lib/backup";
import { anonymizeEmployee } from "@/lib/privacy-actions";
import { ensureTimesheet } from "@/lib/timesheet";
import { shortDate } from "@/lib/format";
import ConfirmDelete from "@/components/ConfirmDelete";

export const dynamic = "force-dynamic";

const RETENTION: [string, string][] = [
  ["Ведомости за заплати", "50 години (чл. 12, ал. 1, т. 1 Закон за счетоводството)"],
  ["Регистри, дневници, финансови отчети", "10 години (чл. 12, ал. 1, т. 2 ЗСч)"],
  ["Първични документи (фактури, договори)", "до изтичане на давността за данъчна ревизия, обикновено 10 години"],
  ["Трудови досиета", "50 години след прекратяване, по Кодекса на труда и ЗСч"],
  ["Имейли и IBAN на напуснали", "може да се изтрият, след като няма плащания към тях"],
];

export default async function Privacy({ searchParams }: { searchParams: Promise<{ err?: string; done?: string }> }) {
  const sp = await searchParams;
  const pg = await db();
  await ensureTimesheet(pg);
  const emps = (await pg.query<{ id: number; name: string; end_date: string | null; email: string | null; iban: string | null }>("select id, name, end_date::text, email, iban from employees order by name")).rows;
  const civil = (await pg.query<{ n: number }>("select count(*)::int n from civil_contracts")).rows[0].n;
  const people = (await pg.query<{ n: number }>("select count(*)::int n from parties where length(coalesce(eik,''))=10")).rows[0]?.n ?? 0;
  const cid = await activeCompanyId();
  const backups = listBackups(cid);
  const checks: [boolean, string, string][] = [
    [!authDisabled(), "Вход с парола", authDisabled() ? "Входът е изключен (AUTH_DISABLED=1). Включете го, ако програмата е достъпна от мрежата." : "Всеки потребител влиза с парола и роля."],
    [!!process.env.AUTH_SECRET, "Таен ключ за сесиите", process.env.AUTH_SECRET ? "Зададен е AUTH_SECRET." : "Използва се ключ, създаден автоматично. На сървър задайте AUTH_SECRET."],
    [!!backupKey(), "Криптирани архиви", backupKey() ? "Архивите се криптират с AES-256 (BACKUP_KEY)." : "Задайте BACKUP_KEY (парола), за да се криптират архивите."],
    [backups.length > 0, "Автоматичен дневен архив", backups.length ? `Последен: ${shortDate(backups[0].at.slice(0, 10))}, пазят се 14 дни.` : "Още няма архив."],
    [!!process.env.BACKUP_COPY_DIR && fs.existsSync(process.env.BACKUP_COPY_DIR), "Копие извън компютъра", process.env.BACKUP_COPY_DIR ? `Копира се в ${process.env.BACKUP_COPY_DIR}.` : "Задайте BACKUP_COPY_DIR към папка в iCloud Drive или Dropbox."],
  ];
  return (
    <>
      <PageHeader title="Сигурност и лични данни" subtitle="Защита на данните, архиви и GDPR" />
      <Notice err={sp.err} ok={sp.done && "Данните за контакт са изтрити."} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} />Защита</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {checks.map(([ok, t, d]) => <li key={t} className="flex gap-3">{ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <CircleAlert size={18} className="shrink-0 text-amber-600" />}<span><b className="font-medium">{t}</b><span className="block text-slate-600">{d}</span></span></li>)}
          </ul>
          <p className="mt-4 text-sm text-slate-600">На Mac включете FileVault (Системни настройки → Поверителност и сигурност), за да е криптиран целият диск с базите. <Link href="/backup" className="font-semibold text-emerald-700 underline">Архиви</Link> · <Link href="/audit" className="font-semibold text-emerald-700 underline">Дневник на действията</Link></p>
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Какви лични данни има</h2>
          <ul className="mt-3 space-y-1 text-sm text-slate-700">
            <li>Служители: {emps.length} ({emps.filter((e) => e.end_date).length} напуснали)</li>
            <li>Граждански договори: {civil}</li>
            <li>Контрагенти физически лица: {people}</li>
          </ul>
          <h3 className="mt-4 text-sm font-semibold">Срокове за съхранение</h3>
          <table className="mt-2 w-full text-sm"><tbody className="divide-y divide-slate-100">{RETENTION.map(([a, b]) => <tr key={a}><td className="py-1.5 pr-3 font-medium">{a}</td><td className="text-slate-600">{b}</td></tr>)}</tbody></table>
        </Card>
        <Card className="p-5 lg:col-span-2">
          <h2 className="font-semibold">Искане от служител</h2>
          <p className="mt-1 text-sm text-slate-600">Всеки има право да получи копие на данните си. Свалете ги като файл и му ги предайте. След напускане можете да изтриете имейла и банковата сметка.</p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {emps.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span><b className="font-medium">{e.name}</b><span className={cx("ml-2 text-xs", e.end_date ? "text-slate-500" : "text-emerald-700")}>{e.end_date ? `напуснал ${shortDate(e.end_date)}` : "на работа"}</span></span>
                <span className="flex items-center gap-2">
                  <a href={`/privacy/export?employee=${e.id}`} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><Download size={14} />Данните му</a>
                  {e.end_date && (e.email || e.iban) && <ConfirmDelete small action={anonymizeEmployee} fields={{ id: e.id }} label="Изтрий контактите" warning="Имейлът и IBAN ще бъдат изтрити." />}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="mt-6"><Explain title="Защо не изтриваме всичко">
        Законът задължава фирмата да пази ведомостите и счетоводните документи дълги години. Затова при искане за изтриване премахваме само данните, които вече не са нужни, като имейл и банкова сметка. Останалото е защитено с пароли, роли и криптирани архиви.
      </Explain></div>
    </>
  );
}
