"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Card, cx } from "@/components/ui";
import { input } from "@/lib/styles";
import { autoMap, FIELDS, guessCurrency, KIND_LABEL, parseCsv, validate, type ImportCurrency, type ImportKind } from "@/lib/import-core";
import { decodeBytes } from "@/lib/statement";
import { importRows, type ImportResult } from "@/lib/import-actions";
import DateInput from "@/components/DateInput";

const SAMPLE: Record<ImportKind, string> = { opening: "/import/nachalni-salda.csv", parties: "/import/kontragenti.csv", invoices: "/import/fakturi.csv", items: "/import/stoki.csv" };
const HELP: Record<ImportKind, string> = {
  opening: "Оборотна ведомост или салда към датата на преминаване: код на сметката, име, дебитно и кредитно крайно салдо. Аналитичните сметки (напр. 411/1) се събират в синтетичната. В Microinvest Delta обикновено е от Справки → Оборотна ведомост → експорт в Excel; в Ажур от Справки → Оборотна ведомост. Запишете таблицата като CSV.",
  parties: "Списък с клиенти и доставчици: име, ЕИК, ДДС номер, държава, адрес. Дубликатите се разпознават по ЕИК. В повечето програми е в номенклатурата „Партньори“ / „Контрагенти“ с бутон за експорт.",
  invoices: "Регистър на фактурите (например от дневниците за продажби и покупки): вид, номер, дата, контрагент или ЕИК, основа и ДДС. Всяка фактура се записва с един ред и се осчетоводява. Отрицателна основа се записва като кредитно известие.",
  items: "Номенклатура на стоките и материалите: код, наименование, мярка, вид, наличност и доставна цена. Наличността се въвежда без счетоводен запис, защото стойността ѝ вече е в началните салда на 302/303/304.",
};

export default function ImportClient({ today }: { today: string }) {
  const [kind, setKind] = useState<ImportKind>("opening");
  const [rows, setRows] = useState<string[][] | null>(null);
  const [header, setHeader] = useState<string[]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [hasHeader, setHasHeader] = useState(true);
  const [fileName, setFileName] = useState("");
  const [date, setDate] = useState(`${today.slice(0, 4)}-01-01`);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [currency, setCurrency] = useState<ImportCurrency>("EUR");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  function reset(k: ImportKind) { setKind(k); setRows(null); setResult(null); setFileName(""); }
  async function onFile(f?: File) {
    if (!f) return;
    setResult(null); setFileName(f.name);
    const all = parseCsv(decodeBytes(await f.arrayBuffer()));
    setHeader(all[0] ?? []); setRows(all); setHasHeader(true); setMap(autoMap(kind, all[0] ?? [])); setCurrency(guessCurrency(all.slice(1)));
  }
  const data = useMemo(() => (rows ? (hasHeader ? rows.slice(1) : rows) : []), [rows, hasHeader]);
  const checked = useMemo(() => (rows ? validate(kind, data, map, currency) : []), [rows, data, kind, map, currency]);
  const errors = checked.filter((c) => c.errors.length);
  const cols = Math.max(0, ...(rows ?? []).slice(0, 50).map((r) => r.length));
  const colName = (i: number) => (hasHeader && header[i] ? header[i] : `Колона ${i + 1}`);

  function save() {
    start(async () => {
      try { setResult(await importRows(kind, data, map, { date, updateExisting, currency })); }
      catch (e) { setResult({ ok: false, saved: 0, skipped: 0, messages: [e instanceof Error ? e.message : "Нещо се обърка."] }); }
    });
  }

  return (
    <div className="space-y-5">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {(Object.keys(KIND_LABEL) as ImportKind[]).map((k) => (
          <button key={k} type="button" onClick={() => reset(k)} className={cx("shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium ring-1", k === kind ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{KIND_LABEL[k]}</button>
        ))}
      </div>

      <Card className="p-5">
        <p className="text-sm leading-relaxed text-slate-600">{HELP[kind]}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input ref={ref} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          <button type="button" onClick={() => ref.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"><Upload size={16} />Избери CSV файл</button>
          <a href={SAMPLE[kind]} download className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Примерен шаблон</a>
          {fileName && <span className="inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} />{fileName} · {data.length} реда</span>}
        </div>
        <p className="mt-2 text-xs text-slate-500">Excel файл: отворете го и изберете „Запиши като“ → CSV. Кодировката (UTF-8 или Windows-1251) и разделителят (; , или табулация) се разпознават сами.</p>
      </Card>

      {rows && (
        <Card className="p-5">
          <h2 className="font-semibold">1. Кои колони какво съдържат</h2>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />Първият ред е заглавие</label>
          {kind !== "parties" && (
            <div className={cx("mt-3 rounded-xl p-3 text-sm ring-1", currency === "BGN" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-slate-50 ring-slate-200")}>
              <label className="flex flex-wrap items-center gap-2 font-medium">Сумите във файла са в
                <select value={currency} onChange={(e) => setCurrency(e.target.value as ImportCurrency)} className="h-9 rounded-lg bg-white px-2 ring-1 ring-slate-200">
                  <option value="EUR">евро</option><option value="BGN">лева</option>
                </select>
              </label>
              <p className="mt-1 text-xs">{currency === "BGN" ? "Програмата работи в евро. Всяка сума ще се превърне по фиксирания курс 1,95583 лв. за 1 евро и ще се закръгли до цент." : "Ако файлът е от стара програма за 2025 г. или по-рано, сумите са в левове: изберете „лева“."}</p>
            </div>
          )}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS[kind].map((f) => (
              <label key={f.key} className="text-sm">{f.label}{f.required && <span className="text-rose-600"> *</span>}
                <select value={map[f.key] ?? -1} onChange={(e) => setMap((m) => ({ ...m, [f.key]: Number(e.target.value) }))} className={input + " mt-1"}>
                  <option value={-1}>— няма —</option>
                  {Array.from({ length: cols }, (_, i) => <option key={i} value={i}>{colName(i)}</option>)}
                </select>
              </label>
            ))}
            {(kind === "opening" || kind === "items") && <label className="text-sm">{kind === "opening" ? "Салда към дата" : "Наличност към дата"}<DateInput value={date} onChange={(e) => setDate(e.target.value)} className={input + " mt-1"} /></label>}
            {kind === "parties" && <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />Обнови съществуващите със същия ЕИК</label>}
          </div>
        </Card>
      )}

      {rows && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">2. Преглед</h2>
            {errors.length ? <span className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-700"><AlertTriangle size={16} />{errors.length} реда с грешки</span>
              : <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CheckCircle2 size={16} />Всички {data.length} реда са наред</span>}
          </div>
          {errors.length > 0 && <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{errors.slice(0, 50).map((e) => <li key={e.row}>{e.row ? `Ред ${e.row}: ` : ""}{e.errors.join("; ")}</li>)}</ul>}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3 font-medium">Ред</th>{FIELDS[kind].filter((f) => map[f.key] >= 0).map((f) => <th key={f.key} className="pr-3 font-medium">{f.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.slice(0, 30).map((r, i) => (
                  <tr key={i} className={checked[i]?.errors.length ? "bg-rose-50/60" : ""}>
                    <td className="py-1.5 pr-3 text-slate-500">{i + (hasHeader ? 2 : 1)}</td>
                    {FIELDS[kind].filter((f) => map[f.key] >= 0).map((f) => <td key={f.key} className="max-w-[16rem] truncate pr-3">{r[map[f.key]]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            {data.length > 30 && <p className="mt-2 text-xs text-slate-500">Показани са първите 30 от {data.length} реда.</p>}
          </div>
          <button type="button" onClick={save} disabled={busy || errors.length > 0 || !data.length} className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40">
            {busy && <Loader2 size={16} className="animate-spin" />}Запиши {data.length} реда
          </button>
        </Card>
      )}

      {result && (
        <div className={cx("rounded-xl p-4 text-sm ring-1", result.ok ? "bg-emerald-50 text-emerald-900 ring-emerald-100" : "bg-rose-50 text-rose-900 ring-rose-100")}>
          {result.messages.map((m, i) => <p key={i} className={i === 0 ? "font-semibold" : "mt-1"}>{m}</p>)}
          {result.ok && <p className="mt-2"><Link className="font-semibold underline" href={{ opening: "/ledger/opening", parties: "/parties", invoices: "/invoices", items: "/stock" }[kind]}>Виж резултата</Link></p>}
        </div>
      )}
    </div>
  );
}
