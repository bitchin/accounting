import { FileCode2, Mail, Send } from "lucide-react";
import { Card } from "@/components/ui";
import FileCheck from "@/components/FileCheck";
import { db } from "@/lib/db";
import { buildEinvoice } from "@/lib/einvoice-db";
import { sendEinvoice } from "@/lib/einvoice-actions";
import { mailConfigured } from "@/lib/mail";
import { input } from "@/lib/styles";

/** Карта „Електронна фактура“ на издаден документ: проверка, изтегляне, изпращане по имейл. */
export default async function EinvoiceCard({ id }: { id: number }) {
  const pg = await db();
  let e: Awaited<ReturnType<typeof buildEinvoice>>;
  try { e = await buildEinvoice(pg, id); } catch { return null; }
  const sent = (await pg.query<{ at: string | null; to: string | null }>("select to_char(einv_sent_at, 'DD.MM.YYYY HH24:MI') at, einv_sent_to \"to\" from invoices where id=$1", [id])).rows[0];
  const errors = e.issues.filter((i) => i.level === "error").length;
  return (
    <Card className="p-5" id="einvoice">
      <h2 className="flex items-center gap-2 font-semibold"><FileCode2 size={18} className="text-emerald-600" />Електронна фактура</h2>
      <p className="mt-1 text-sm text-slate-600">XML файл по европейския стандарт EN 16931 (UBL, Peppol). Счетоводната програма на клиента го чете сама, без преписване.</p>
      <FileCheck issues={e.issues} what="е-фактурата" detail="задължителни полета, суми, ДДС по ставки, номера и сметка" errText="клиентът или неговата програма вероятно ще я върнат. Поправете фактурата или данните на клиента." />
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={`/invoices/${id}/ubl`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Изтегли XML</a>
        <a href={`/invoices/${id}/ubl?pdf=1`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">XML с вграден PDF</a>
      </div>
      {sent?.at && <p className="mt-3 flex items-center gap-2 text-sm text-emerald-800"><Mail size={16} />Изпратена на {sent.to} на {sent.at}</p>}
      <form action={sendEinvoice} className="mt-4 space-y-2">
        <input type="hidden" name="id" value={id} />
        <label className="block text-sm font-medium">Изпрати по имейл
          <input name="to" type="email" required defaultValue={sent?.to ?? e.email ?? ""} placeholder="buh@klient.bg" className={input + " mt-1.5"} />
        </label>
        {!e.email && <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="save_email" defaultChecked className="size-4 accent-emerald-600" />Запомни имейла за този клиент</label>}
        {errors > 0 && <label className="flex items-center gap-2 text-sm text-rose-800"><input type="checkbox" name="force" className="size-4 accent-rose-600" />Изпрати въпреки грешките</label>}
        <button disabled={!mailConfigured()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><Send size={16} />{sent?.at ? "Изпрати отново" : "Изпрати"}</button>
        {!mailConfigured() && <p className="text-xs text-slate-500">Имейлите не са настроени напълно. <a href="/settings/mail" className="font-medium text-emerald-700 underline">Настройки на пощата</a>.</p>}
        <p className="text-xs text-slate-500">Клиентът получава XML и PDF. Изпращането през мрежата Peppol изисква доставчик (точка за достъп); когато законът го въведе, файлът е същият.</p>
      </form>
    </Card>
  );
}
