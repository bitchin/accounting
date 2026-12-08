import Link from "next/link";
import { Building2, Palette, Plus } from "lucide-react";
import { getLetterhead } from "@/lib/letterhead";
import { Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import CompanyFields from "@/components/CompanyFields";
import { getCompany } from "@/lib/queries";
import { saveNapCodes, saveSettings, setOnboardingHidden } from "@/lib/company-actions";
import { napCodes } from "@/lib/nap-codes";
import { NOI_TP } from "@/lib/noi-pril9-xml";
import { saveNextInvoiceNo } from "@/lib/invoice-actions";
import { nextInvoiceNumber } from "@/lib/invoice-queries";
import { input } from "@/lib/styles";
import { db, lockedUntil } from "@/lib/db";
import { currentRole, hasRole } from "@/lib/access";
import { lockPeriod, unlockPeriod } from "@/lib/lock-actions";
import { longDate } from "@/lib/format";
import { aiConfig, mask, providerName, readAiFile, DEFAULT_MODELS } from "@/lib/ai/config";
import { saveAi, testAi } from "@/lib/ai/actions";
import DateInput from "@/components/DateInput";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string; locked?: string; unlocked?: string; aiok?: string }> }) {
  const sp = await searchParams;
  const [c, next, lu, isOwner, nc, lh] = await Promise.all([getCompany(), nextInvoiceNumber(), db().then(lockedUntil), hasRole("owner"), db().then(napCodes), getLetterhead()]);
  const { user } = await currentRole();
  return (
    <>
      <PageHeader title="Данни за фирмата" subtitle="Използват се във фактурите, договорите, декларациите и фишовете"
        action={<div className="flex flex-wrap gap-2"><Link href="/companies" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Building2 size={18} />Всички фирми</Link><Link href="/companies/new" className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Plus size={18} />Нова фирма</Link></div>} />
      <Notice err={sp.err} ok={(sp.aiok && `Ключът за ${providerName(sp.aiok === "openai" ? "openai" : "anthropic")} работи.`) || (sp.saved && "Данните са запазени.") || (sp.locked && "Периодът е заключен.") || (sp.unlocked && "Периодът е отключен.")} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <Card className="p-5 md:p-6">
          <form action={saveSettings} className="space-y-5">
            <CompanyFields c={c} full />
            <button className="h-12 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700 sm:w-auto sm:px-8">Запази</button>
          </form>
        </Card>
        <Card className="p-5 md:p-6 lg:col-start-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">Бланка за документите</h2><p className="mt-1 text-sm text-slate-600">{lh.enabled ? "Включена: логото и данните на фирмата излизат на договори, фактури, ордери и писма." : "Добавете лого, цвят, печат и подпис, за да излизат на договорите, фактурите и писмата."}</p></div>
            <Link href="/settings/letterhead" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Palette size={18} />{lh.enabled ? "Промени бланката" : "Направи бланка"}</Link>
          </div>
        </Card>
        <Card className="scroll-mt-20 p-5 md:p-6 lg:col-start-1" id="nap">
          <h2 className="font-semibold">Кодове за декларациите към НАП</h2>
          <p className="mt-1 text-sm text-slate-600">Нужни са за Декларация 1, трудовите договори (ЕТЗ) и VIES. Ако не ги знаете, питайте счетоводителя или вижте последната подадена Декларация 1.</p>
          <form action={saveNapCodes} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-sm">КИД на основната дейност<input name="kid" defaultValue={nc.kid} placeholder="напр. 1039" inputMode="numeric" className={input + " mt-1"} /><span className="mt-1 block text-xs text-slate-500">Код по Класификатора на икономическите дейности, 4 цифри</span></label>
            <label className="text-sm">ЕКАТТЕ на мястото на работа<input name="ekatte" defaultValue={nc.ekatte} placeholder="напр. 68134" inputMode="numeric" className={input + " mt-1"} /><span className="mt-1 block text-xs text-slate-500">Код на населеното място, 5 цифри</span></label>
            <label className="text-sm">Град<input name="city" defaultValue={nc.city} className={input + " mt-1"} /></label>
            <label className="text-sm">Пощенски код<input name="postcode" defaultValue={nc.postcode} inputMode="numeric" className={input + " mt-1"} /></label>
            <label className="text-sm sm:col-span-2">ЕГН на управителя (подава VIES декларацията)<input name="manager_egn" defaultValue={nc.manager_egn} inputMode="numeric" className={input + " mt-1"} /></label>
            <label className="text-sm sm:col-span-2">Териториално поделение на НОИ (за болничните, Приложение 9)
              <select name="noi_ro" defaultValue={nc.noi_ro ?? ""} className={input + " mt-1"}><option value="">— изберете —</option>{Object.entries(NOI_TP).map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}</select></label>
            <button className="h-11 rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50 sm:col-span-2 sm:w-auto sm:px-6">Запази кодовете</button>
          </form>
        </Card>
        {user.admin && <Card className="p-5 md:p-6 lg:col-start-1"><h2 className="font-semibold">Поща и изпращане на фактури</h2><p className="mt-1 text-sm text-slate-600">Настройте SMTP сървър и подател за всички фирми.</p><Link href="/settings/mail" className="mt-3 inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Настройки на пощата</Link></Card>}
        <AiCard isOwner={isOwner} />
        <div className="space-y-6 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <Card className="p-5">
          <h2 className="font-semibold">Номерация на фактурите</h2>
          <p className="mt-1 text-sm text-slate-600">Фактурите, известията и протоколите имат обща поредица от 10 цифри. Ако преди сте издавали от друга програма, въведете номера, от който да продължим.</p>
          <form action={saveNextInvoiceNo} className="mt-3 flex gap-2">
            <input name="next_invoice_no" inputMode="numeric" defaultValue={next} aria-label="Следващ номер" className={input + " min-w-0 flex-1 font-mono"} />
            <button className="h-11 shrink-0 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
          </form>
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Първи стъпки</h2>
          <p className="mt-1 text-sm text-slate-600">Списъкът на началната страница с това, което трябва да въведете, за да заработи програмата.</p>
          <form action={setOnboardingHidden} className="mt-3"><input type="hidden" name="hidden" value="0" /><button className="h-11 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Покажи първите стъпки</button></form>
        </Card>
        <Card className="scroll-mt-20 p-5" id="lock">
          <h2 className="font-semibold">Заключен период</h2>
          <p className="mt-1 text-sm text-slate-600">{lu ? <>Заключено до <b>{longDate(lu)}</b> включително. Документи с дата до тогава не може да се добавят, променят или трият.</> : "Няма заключен период. Заключете месеците, които са подадени в НАП, за да не се променят по невнимание."}</p>
          <form action={lockPeriod} className="mt-3 flex gap-2">
            <input type="hidden" name="back" value="/settings" />
            <DateInput name="locked_until" required defaultValue={lu ?? ""} aria-label="Заключи периода до" className={input + " h-11"} wrapClassName="min-w-0 flex-1" />
            <button className="h-11 shrink-0 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Заключи периода до</button>
          </form>
          {lu && isOwner && <form action={unlockPeriod} className="mt-2"><input type="hidden" name="back" value="/settings" /><button className="text-sm font-medium text-rose-700 hover:underline">Отключи напълно</button></form>}
        </Card>
        <Explain title="Защо са нужни">
          Името, ЕИК и ДДС номерът излизат във всяка фактура и декларация към НАП. Управителят подписва трудовите договори. Ако фирмата не е регистрирана по ДДС, програмата няма да начислява ДДС и няма да ви напомня за декларацията до 14-о.
        </Explain>
        </div>
      </div>
    </>
  );
}

function AiCard({ isOwner }: { isOwner: boolean }) {
  const c = aiConfig(), f = readAiFile();
  const src = (k: "anthropicKey" | "openaiKey", env: string) => (f[k] ? "въведен тук" : process.env[env] ? "от .env.local" : "");
  const sel = (name: string, v: string) => (
    <select name={name} defaultValue={v} disabled={!isOwner} className={input + " mt-1"}>
      <option value="anthropic">Claude (Anthropic)</option><option value="openai">OpenAI (ChatGPT)</option>
    </select>
  );
  return (
    <Card className="scroll-mt-20 p-5 md:p-6 lg:col-start-1" id="ai">
      <h2 className="font-semibold">Изкуствен интелект</h2>
      <p className="mt-1 text-sm text-slate-600">Използва се на две места: разчитане на фактури (снимка или PDF) и асистента за въпроси. Изберете кой доставчик да ползва всяко. Документите се изпращат към избрания доставчик само за разчитане.</p>
      <form action={saveAi} className="mt-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-sm">Разчитане на фактури{sel("ocr", c.ocr)}</label>
          <label className="text-sm">Асистент{sel("assistant", c.assistant)}</label>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <fieldset className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <legend className="px-1 text-sm font-semibold">Claude (Anthropic)</legend>
            <label className="block text-sm">API ключ<input name="anthropicKey" type="password" autoComplete="off" disabled={!isOwner} placeholder={c.anthropicKey ? `${mask(c.anthropicKey)} (${src("anthropicKey", "ANTHROPIC_API_KEY")})` : "sk-ant-..."} className={input + " mt-1 font-mono"} /></label>
            <label className="mt-2 block text-sm">Модел<input name="anthropicModel" defaultValue={f.anthropicModel ?? ""} disabled={!isOwner} placeholder={DEFAULT_MODELS.anthropic} className={input + " mt-1 font-mono"} /></label>
            {f.anthropicKey && isOwner && <label className="mt-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="clear_anthropic" />Изтрий запазения ключ</label>}
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="mt-2 block text-xs text-emerald-700 underline">Вземете ключ от console.anthropic.com</a>
          </fieldset>
          <fieldset className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <legend className="px-1 text-sm font-semibold">OpenAI</legend>
            <label className="block text-sm">API ключ<input name="openaiKey" type="password" autoComplete="off" disabled={!isOwner} placeholder={c.openaiKey ? `${mask(c.openaiKey)} (${src("openaiKey", "OPENAI_API_KEY")})` : "sk-..."} className={input + " mt-1 font-mono"} /></label>
            <label className="mt-2 block text-sm">Модел<input name="openaiModel" defaultValue={f.openaiModel ?? ""} disabled={!isOwner} placeholder={DEFAULT_MODELS.openai} className={input + " mt-1 font-mono"} /></label>
            {f.openaiKey && isOwner && <label className="mt-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="clear_openai" />Изтрий запазения ключ</label>}
            <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="mt-2 block text-xs text-emerald-700 underline">Вземете ключ от platform.openai.com</a>
          </fieldset>
        </div>
        {isOwner ? <button className="h-11 rounded-xl bg-white px-6 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази настройката</button>
          : <p className="text-xs text-slate-500">Само собственикът може да променя тази настройка.</p>}
      </form>
      {isOwner && (
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          {(["anthropic", "openai"] as const).map((p) => (
            <form key={p} action={testAi}><input type="hidden" name="provider" value={p} /><button className="font-medium text-sky-700 hover:underline">Провери ключа за {providerName(p)}</button></form>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Ключовете се пазят на сървъра (файл ai.json в папката с данните) и важат за всички фирми. Празно поле оставя стария ключ.</p>
    </Card>
  );
}
