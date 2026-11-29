// Проверка на файловете за НАП преди подаване. Чете готовите файлове наново, поле по поле, по описанието в
// nap-specs.md (Приложения № 12 и 15 към ППЗДДС, Наредба Н-13) и сверява сумите между тях.
// Не замества програмите на НАП („Дневници по ЗДДС“ и програмата за обр. 1/6), но хваща грешките, заради които
// файлът би бил върнат: грешна дължина, формат на сума или дата, номерация, суми, които не се връзват.
// Файлът няма външни зависимости, за да се тества направо с node (npm test).

export type Issue = { file: string; line?: number; field?: string; level: "error" | "warn"; msg: string };

type F = [code: string, len: number, type: "T" | "N" | "A" | "D"];
const amts = (codes: string[]): F[] => codes.map((c) => [c, 15, "A"]);

const DEKLAR: F[] = [
  ["00-01", 15, "T"], ["00-02", 50, "T"], ["00-03", 6, "T"], ["00-04", 50, "T"], ["00-05", 15, "N"], ["00-06", 15, "N"],
  ...amts(["01-01", "01-20", "01-11", "01-21", "01-12", "01-22", "01-23", "01-13", "01-24", "01-14", "01-15", "01-16", "01-17", "01-18", "01-19",
    "01-30", "01-31", "01-41", "01-32", "01-42", "01-43"]),
  ["01-33", 4, "N"],
  ...amts(["01-40", "01-50", "01-60", "01-70", "01-71", "01-80", "01-81", "01-82"]),
];
const PRODAGBI: F[] = [
  ["02-00", 15, "T"], ["02-01", 6, "T"], ["02-02", 4, "N"], ["02-03", 15, "N"], ["02-04", 2, "T"], ["02-05", 20, "T"], ["02-06", 10, "D"],
  ["02-07", 15, "T"], ["02-08", 50, "T"], ["02-09", 30, "T"],
  ...amts(["02-10", "02-20", "02-11", "02-21", "02-12", "02-26", "02-22", "02-23", "02-13", "02-24", "02-14", "02-15", "02-16", "02-17", "02-18", "02-19", "02-25"]),
  ["02-27", 2, "T"],
];
const POKUPKI: F[] = [
  ["03-02", 15, "T"], ["03-01", 6, "T"], ["03-03", 4, "N"], ["03-04", 15, "N"], ["03-05", 2, "T"], ["03-06", 20, "T"], ["03-07", 10, "D"],
  ["03-08", 15, "T"], ["03-09", 50, "T"], ["03-10", 30, "T"],
  ...amts(["03-30", "03-31", "03-41", "03-32", "03-42", "03-43", "03-44"]),
  ["03-45", 2, "T"],
];
export const WIDTH = { DEKLAR: 590, PRODAGBI: 424, POKUPKI: 274 };
const SALE_CODES = new Set(["01", "02", "03", "04", "07", "09", "11", "12", "13", "81", "82", "91", "93", "94", "95"]);
const PURCHASE_CODES = new Set(["01", "02", "03", "05", "07", "09", "11", "12", "13", "91", "92", "93", "94", "95"]);

// windows-1251: ASCII, кирилица А–я и малко специални знаци
const CP1251_OK = /^[\x20-\x7eА-яЁёЀ-џ№–—„“”‘’…«»§©®°±·•€ ]*$/;
const AMOUNT = /^-?(0|[1-9]\d*)\.\d{2}$/;
const toCents = (s: string) => { const neg = s.startsWith("-"); const [a, b] = s.replace("-", "").split("."); return (neg ? -1 : 1) * (Number(a) * 100 + Number(b)); };
const money = (c: number) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, "0")} €`;

/** Разделя файла на записи; проверява CR LF. */
function records(file: string, text: string, out: Issue[]): string[] {
  if (!text) return [];
  if (!text.endsWith("\r\n")) out.push({ file, level: "error", msg: "Последният ред трябва да завършва с CR LF." });
  const lines = text.replace(/\r\n$/, "").split("\r\n");
  lines.forEach((l, i) => { if (/[\r\n]/.test(l)) out.push({ file, line: i + 1, level: "error", msg: "Редът съдържа нов ред без CR LF (вероятно в име или описание)." }); });
  return lines;
}

/** Разчита запис с фиксирана ширина и проверява всяко поле. */
function parseFixed(file: string, line: number, rec: string, layout: F[], out: Issue[]) {
  const width = layout.reduce((s, f) => s + f[1], 0);
  if (rec.length !== width) { out.push({ file, line, level: "error", msg: `Записът е ${rec.length} знака, а трябва да е ${width}.` }); return null; }
  if (!CP1251_OK.test(rec)) out.push({ file, line, level: "error", msg: "Има знаци, които не съществуват в windows-1251." });
  const v: Record<string, string> = {}, n: Record<string, number> = {};
  let pos = 0;
  for (const [code, len, type] of layout) {
    const raw = rec.slice(pos, pos + len); pos += len;
    const t = raw.trim();
    v[code] = t;
    if (type === "A") {
      if (t && !AMOUNT.test(t)) out.push({ file, line, field: code, level: "error", msg: `Сумата „${t}“ не е във вида 1234.56 (без водещи нули).` });
      else if (t && raw !== t.padStart(len)) out.push({ file, line, field: code, level: "error", msg: "Сумата трябва да е подравнена вдясно." });
      n[code] = t && AMOUNT.test(t) ? toCents(t) : 0;
    } else if (type === "N") {
      if (t && !/^\d+(\.\d+)?$/.test(t)) out.push({ file, line, field: code, level: "error", msg: `„${t}“ не е число.` });
      else if (t && raw !== t.padStart(len)) out.push({ file, line, field: code, level: "error", msg: "Числото трябва да е подравнено вдясно." });
      n[code] = Number(t || 0);
    } else if (type === "D") {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
      const date = m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null;
      const ok = m && date && date.getUTCFullYear() === +m[3] && date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[1];
      if (!ok) out.push({ file, line, field: code, level: "error", msg: `Датата „${t}“ не е във вида дд/мм/гггг.` });
      else v[code] = `${m![3]}-${m![2]}-${m![1]}`;
    } else {
      if (t && raw !== t.padEnd(len)) out.push({ file, line, field: code, level: "error", msg: "Текстът трябва да е подравнен вляво." });
      if (t.includes("?")) out.push({ file, line, field: code, level: "warn", msg: `„${t}“ съдържа „?“: вероятно знак, който няма в windows-1251, е заменен.` });
    }
  }
  return { v, n };
}

const sameSign = (vals: number[]) => !(vals.some((x) => x > 0) && vals.some((x) => x < 0));
const EU_VAT = /^(AT|BE|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z+*]{2,12}$/;

export type VatFiles = { deklar: string; prodagbi: string; pokupki: string; vies?: string };

/** Проверява DEKLAR, PRODAGBI, POKUPKI и VIES за месеца. */
export function checkVatFiles(f: VatFiles, year: number, month: number): Issue[] {
  const out: Issue[] = [];
  const per = `${year}${String(month).padStart(2, "0")}`;
  const ym = `${year}-${String(month).padStart(2, "0")}`;

  // ---- DEKLAR ----
  const dl = records("DEKLAR.TXT", f.deklar, out);
  if (dl.length !== 1) out.push({ file: "DEKLAR.TXT", level: "error", msg: `Файлът трябва да има точно един запис, а има ${dl.length}.` });
  const d = dl[0] ? parseFixed("DEKLAR.TXT", 1, dl[0], DEKLAR, out) : null;
  const myVat = d?.v["00-01"] ?? "";
  if (d) {
    if (!/^BG\d{9,10}$/.test(myVat)) out.push({ file: "DEKLAR.TXT", field: "00-01", level: "error", msg: `ДДС номерът на фирмата „${myVat}“ трябва да е BG и 9 или 10 цифри. Попълнете го в „Данни за фирмата“.` });
    if (!d.v["00-02"]) out.push({ file: "DEKLAR.TXT", field: "00-02", level: "error", msg: "Липсва името на фирмата." });
    if (d.v["00-03"] !== per) out.push({ file: "DEKLAR.TXT", field: "00-03", level: "error", msg: `Периодът е „${d.v["00-03"]}“, а трябва да е ${per}.` });
    if (!d.v["00-04"]) out.push({ file: "DEKLAR.TXT", field: "00-04", level: "warn", msg: "Липсва лицето, което подава (счетоводител или управител в „Данни за фирмата“)." });
  }

  // ---- дневници ----
  const sales = records("PRODAGBI.TXT", f.prodagbi, out).map((r, i) => parseFixed("PRODAGBI.TXT", i + 1, r, PRODAGBI, out));
  const purch = records("POKUPKI.TXT", f.pokupki, out).map((r, i) => parseFixed("POKUPKI.TXT", i + 1, r, POKUPKI, out));
  const reg = (file: string, rows: ReturnType<typeof parseFixed>[], p: "02" | "03") => rows.forEach((r, i) => {
    if (!r) return;
    const line = i + 1, k = (x: string) => `${p}-${x}`;
    const vatF = p === "02" ? "02-00" : "03-02", perF = p === "02" ? "02-01" : "03-01", seqF = p === "02" ? "02-03" : "03-04";
    const typeF = p === "02" ? "02-04" : "03-05", numF = p === "02" ? "02-05" : "03-06", dateF = p === "02" ? "02-06" : "03-07";
    const inF = p === "02" ? "02-07" : "03-08", nameF = p === "02" ? "02-08" : "03-09";
    if (r.v[vatF] !== myVat) out.push({ file, line, field: vatF, level: "error", msg: "ДДС номерът на фирмата е различен от този в DEKLAR.TXT." });
    if (r.v[perF] !== per) out.push({ file, line, field: perF, level: "error", msg: `Периодът е „${r.v[perF]}“, а трябва да е ${per}.` });
    if (r.n[seqF] !== line) out.push({ file, line, field: seqF, level: "error", msg: `Поредният номер е ${r.n[seqF]}, а трябва да е ${line} (без пропуски и повторения).` });
    const codes = p === "02" ? SALE_CODES : PURCHASE_CODES;
    if (!codes.has(r.v[typeF])) out.push({ file, line, field: typeF, level: "error", msg: `Видът на документа „${r.v[typeF]}“ не е допустим в ${p === "02" ? "дневника за продажбите" : "дневника за покупките"}.` });
    if (!r.v[numF]) out.push({ file, line, field: numF, level: "error", msg: "Липсва номер на документа." });
    else if (p === "02" && ["01", "02", "03"].includes(r.v[typeF]) && !/^\d{10}$/.test(r.v[numF])) out.push({ file, line, field: numF, level: "error", msg: `Номерът „${r.v[numF]}“ на издадения документ трябва да е 10 цифри.` });
    if (!r.v[inF]) out.push({ file, line, field: inF, level: "error", msg: "Липсва ИН на контрагента (пише се 999999999999999, ако няма)." });
    if (!r.v[nameF]) out.push({ file, line, field: nameF, level: "error", msg: "Липсва името на контрагента." });
    const date = r.v[dateF];
    if (/^\d{4}-/.test(date)) {
      if (p === "02" && date.slice(0, 7) !== ym && !["09"].includes(r.v[typeF])) out.push({ file, line, field: dateF, level: "warn", msg: `Документ ${r.v[numF]} е с дата ${date.split("-").reverse().join(".")}, извън месеца.` });
      if (p === "03" && date.slice(0, 7) > ym) out.push({ file, line, field: dateF, level: "error", msg: `Документ ${r.v[numF]} е с дата след месеца на декларацията.` });
    }
    const vals = Object.keys(r.n).filter((c) => c.startsWith(p + "-") && !["02-02", "02-03", "03-03", "03-04"].includes(c)).map((c) => r.n[c]);
    if (!sameSign(vals)) out.push({ file, line, level: "error", msg: "Сумите в един запис трябва да са с еднакъв знак (кредитното известие е изцяло с минус)." });
    if (p === "02") {
      const s10 = ["11", "12", "13", "14", "15", "16", "26"].reduce((t, c) => t + r.n[k(c)], 0);
      if (r.n["02-10"] !== s10) out.push({ file, line, field: "02-10", level: "error", msg: `Общата основа ${money(r.n["02-10"])} не е равна на сбора на колоните ${money(s10)}.` });
      const s20 = ["21", "22", "23", "24"].reduce((t, c) => t + r.n[k(c)], 0);
      if (r.n["02-20"] !== s20) out.push({ file, line, field: "02-20", level: "error", msg: `Общият ДДС ${money(r.n["02-20"])} не е равен на сбора на колоните ${money(s20)}.` });
      const vat20 = Math.round(r.n["02-11"] * 0.2), vat9 = Math.round(r.n["02-13"] * 0.09);
      if (Math.abs(vat20 - r.n["02-21"]) > 5) out.push({ file, line, field: "02-21", level: "warn", msg: `ДДС 20% е ${money(r.n["02-21"])}, а 20% от основата е ${money(vat20)}.` });
      if (Math.abs(vat9 - r.n["02-24"]) > 5) out.push({ file, line, field: "02-24", level: "warn", msg: `ДДС 9% е ${money(r.n["02-24"])}, а 9% от основата е ${money(vat9)}.` });
      if (r.n["02-15"] && !EU_VAT.test(r.v["02-07"])) out.push({ file, line, field: "02-07", level: "error", msg: `Доставка в ЕС (ВОД) към „${r.v["02-08"]}“ изисква ДДС номер от друга държава в ЕС, а е „${r.v["02-07"]}“.` });
    }
  });
  reg("PRODAGBI.TXT", sales, "02");
  reg("POKUPKI.TXT", purch, "03");

  // ---- декларацията = сбор от дневниците ----
  if (d) {
    const sum = (rows: typeof sales, c: string, skip: string[], typeF: string) => rows.reduce((t, r) => t + (r && !skip.includes(r.v[typeF]) ? r.n[c] ?? 0 : 0), 0);
    const S = (c: string) => sum(sales, c, ["11", "12", "13", "04"], "02-04"), P = (c: string) => sum(purch, c, ["11", "12", "13", "94", "05"], "03-05");
    const expect: [string, number][] = [
      ["01-01", S("02-10")], ["01-20", S("02-20")], ["01-11", S("02-11")], ["01-21", S("02-21")], ["01-12", S("02-12") + S("02-26")], ["01-22", S("02-22")],
      ["01-23", S("02-23")], ["01-13", S("02-13")], ["01-24", S("02-24")], ["01-14", S("02-14")], ["01-15", S("02-15")], ["01-16", S("02-16")],
      ["01-17", S("02-17")], ["01-18", S("02-18")], ["01-19", S("02-19")],
      ["01-30", P("03-30")], ["01-31", P("03-31")], ["01-41", P("03-41")], ["01-32", P("03-32")], ["01-42", P("03-42")], ["01-43", P("03-43")],
    ];
    for (const [c, e] of expect) if (d.n[c] !== e) out.push({ file: "DEKLAR.TXT", field: c, level: "error", msg: `Клетка ${c} е ${money(d.n[c])}, а сборът от дневника е ${money(e)}.` });
    if (d.n["00-05"] !== sales.length) out.push({ file: "DEKLAR.TXT", field: "00-05", level: "error", msg: `Броят документи за продажби е ${d.n["00-05"]}, а в дневника са ${sales.length}.` });
    if (d.n["00-06"] !== purch.length) out.push({ file: "DEKLAR.TXT", field: "00-06", level: "error", msg: `Броят документи за покупки е ${d.n["00-06"]}, а в дневника са ${purch.length}.` });
    const coefRaw = d.v["01-33"];
    if (d.n["01-42"] && !coefRaw) out.push({ file: "DEKLAR.TXT", field: "01-33", level: "error", msg: "Има покупки с частичен кредит, но коефициентът по чл. 73 липсва." });
    const coef = coefRaw ? Number(coefRaw) : 1;
    if (coefRaw && !(coef >= 0 && coef <= 1)) out.push({ file: "DEKLAR.TXT", field: "01-33", level: "error", msg: `Коефициентът ${coefRaw} трябва да е между 0.00 и 1.00.` });
    const c40 = d.n["01-41"] + Math.round(d.n["01-42"] * coef) + d.n["01-43"];
    if (d.n["01-40"] !== c40) out.push({ file: "DEKLAR.TXT", field: "01-40", level: "error", msg: `Общият данъчен кредит е ${money(d.n["01-40"])}, а трябва да е ${money(c40)} (41 + 42 × коефициент + 43).` });
    const diff = d.n["01-20"] - d.n["01-40"];
    if (d.n["01-50"] !== Math.max(0, diff)) out.push({ file: "DEKLAR.TXT", field: "01-50", level: "error", msg: `ДДС за внасяне е ${money(d.n["01-50"])}, а трябва да е ${money(Math.max(0, diff))}.` });
    if (d.n["01-60"] !== Math.max(0, -diff)) out.push({ file: "DEKLAR.TXT", field: "01-60", level: "error", msg: `ДДС за възстановяване е ${money(d.n["01-60"])}, а трябва да е ${money(Math.max(0, -diff))}.` });
    if (d.n["01-50"] && d.n["01-60"]) out.push({ file: "DEKLAR.TXT", level: "error", msg: "Не може едновременно да има ДДС за внасяне и за възстановяване." });
  }

  // ---- VIES ----
  const vod = sales.reduce((t, r) => t + (r?.n["02-15"] ?? 0), 0);
  if (!f.vies) {
    if (vod) out.push({ file: "VIES.TXT", level: "error", msg: `Има доставки в ЕС (ВОД) за ${money(vod)}, но липсва VIES декларация.` });
    return out;
  }
  const vl = records("VIES.TXT", f.vies, out);
  const W: Record<string, number> = { VHR: 15, VDR: 373, VTR: 368, TTR: 27, VIR: 66 };
  const order = vl.map((l) => l.slice(0, 3));
  if (order.slice(0, 4).join(",") !== "VHR,VDR,VTR,TTR" || order.slice(4).some((t) => t !== "VIR"))
    out.push({ file: "VIES.TXT", level: "error", msg: `Редът на записите трябва да е VHR, VDR, VTR, TTR и после VIR, а е ${order.join(", ")}.` });
  vl.forEach((l, i) => {
    const w = W[l.slice(0, 3)];
    if (w && l.length !== w) out.push({ file: "VIES.TXT", line: i + 1, level: "error", msg: `Запис ${l.slice(0, 3)} е ${l.length} знака, а трябва да е ${w}.` });
    if (!CP1251_OK.test(l)) out.push({ file: "VIES.TXT", line: i + 1, level: "error", msg: "Има знаци, които не съществуват в windows-1251." });
  });
  const num = (s: string) => { const t = s.trim(); if (!t) return 0; if (!/^-?\d+(\.\d{2})?$/.test(t)) return NaN; return toCents(t.includes(".") ? t : `${t}.00`); };
  const vhr = vl.find((l) => l.startsWith("VHR")), vdr = vl.find((l) => l.startsWith("VDR")), vtr = vl.find((l) => l.startsWith("VTR")), ttr = vl.find((l) => l.startsWith("TTR"));
  const virs = vl.filter((l) => l.startsWith("VIR"));
  const vper = `${String(month).padStart(2, "0")}/${year}`;
  if (vhr) {
    if (vhr.slice(3, 10) !== vper) out.push({ file: "VIES.TXT", line: 1, level: "error", msg: `Периодът е „${vhr.slice(3, 10)}“, а трябва да е ${vper}.` });
    if (Number(vhr.slice(10, 15).trim()) !== virs.length) out.push({ file: "VIES.TXT", line: 1, level: "error", msg: `Броят редове е ${vhr.slice(10, 15).trim()}, а записите VIR са ${virs.length}.` });
  }
  if (vdr && !/^\d{10}$/.test(vdr.slice(3, 18).trim())) out.push({ file: "VIES.TXT", line: 2, level: "error", msg: "Липсва ЕГН на лицето, което подава VIES (въведете ЕГН на управителя в „Данни за фирмата“ → кодове за НАП)." });
  if (vdr && !vdr.slice(18, 168).trim()) out.push({ file: "VIES.TXT", line: 2, level: "error", msg: "Липсва името на лицето, което подава VIES." });
  if (vtr && vtr.slice(3, 18).trim() !== myVat) out.push({ file: "VIES.TXT", line: 3, level: "error", msg: "ДДС номерът във VIES е различен от този в DEKLAR.TXT." });
  let goods = 0, tri = 0, svc = 0;
  virs.forEach((l, i) => {
    const line = i + 5;
    if (Number(l.slice(3, 8).trim()) !== i + 1) out.push({ file: "VIES.TXT", line, level: "error", msg: `Номерът на реда е ${l.slice(3, 8).trim()}, а трябва да е ${i + 1}.` });
    const vin = l.slice(8, 23).trim();
    if (!EU_VAT.test(vin)) out.push({ file: "VIES.TXT", line, level: "error", msg: `„${vin}“ не е ДДС номер от друга държава в ЕС (Гърция се пише EL).` });
    const a = [num(l.slice(23, 35)), num(l.slice(35, 47)), num(l.slice(47, 59))];
    if (a.some(Number.isNaN)) out.push({ file: "VIES.TXT", line, level: "error", msg: "Сумите трябва да са числа като 1234.56." });
    goods += a[0] || 0; tri += a[1] || 0; svc += a[2] || 0;
  });
  if (ttr) {
    const total = num(ttr.slice(3, 15)), tGoods = num(ttr.slice(15, 27));
    if (total !== goods + tri + svc) out.push({ file: "VIES.TXT", line: 4, level: "error", msg: `Общата сума ${money(total)} не е равна на сбора на редовете ${money(goods + tri + svc)}.` });
    if (tGoods !== goods) out.push({ file: "VIES.TXT", line: 4, level: "error", msg: `Сумата за стоки ${money(tGoods)} не е равна на сбора на редовете ${money(goods)}.` });
  }
  if (goods !== vod) out.push({ file: "VIES.TXT", level: "error", msg: `Доставките на стоки във VIES (${money(goods)}) не съвпадат с ВОД в дневника за продажбите (${money(vod)}).` });
  return out;
}

// ---------- Декларации обр. 1 и обр. 6 ----------

/** Разделя CSV ред на НАП: текстът е в кавички, числата без. */
function csv(line: string): { vals: string[]; quoted: boolean[] } | null {
  const vals: string[] = [], quoted: boolean[] = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      const j = line.indexOf('"', i + 1);
      if (j < 0) return null;
      vals.push(line.slice(i + 1, j)); quoted.push(true);
      i = j + 1;
      if (i < line.length && line[i] !== ",") return null;
      i++;
    } else {
      const j = line.indexOf(",", i);
      const end = j < 0 ? line.length : j;
      vals.push(line.slice(i, end)); quoted.push(false);
      i = end + 1;
    }
  }
  return { vals, quoted };
}

/** Проверка на ЕГН: дата и контролна цифра. */
export function egnValid(egn: string) {
  if (!/^\d{10}$/.test(egn)) return false;
  const w = [2, 4, 8, 5, 10, 9, 7, 3, 6];
  const c = w.reduce((s, x, i) => s + x * Number(egn[i]), 0) % 11;
  if ((c === 10 ? 0 : c) !== Number(egn[9])) return false;
  let y = Number(egn.slice(0, 2)), m = Number(egn.slice(2, 4));
  const d = Number(egn.slice(4, 6));
  if (m > 40) { m -= 40; y += 2000; } else if (m > 20) { m -= 20; y += 1800; } else y += 1900;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const MONEY = /^\d+\.\d{2}$/;
/** Колоните на обр. 1 (1-базирани), които са суми или проценти. */
const D1_MONEY = [32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50];
const D1_TEXT = [3, 4, 6, 7, 19, 29, 31, 53];

/** Проверява обр. 1 и обр. 6 за месеца и дали вноските в обр. 6 съвпадат с обр. 1. */
export function checkPayrollFiles(f: { d1: string; d6?: string }, year: number, month: number): Issue[] {
  const out: Issue[] = [];
  const F1 = "обр. 1", F6 = "обр. 6";
  const body = (file: string, t: string) => {
    if (!t) return [];
    if (!t.endsWith("\x1a")) out.push({ file, level: "warn", msg: "Файлът не завършва със знака за край (Ctrl+Z)." });
    const s = t.replace(/\x1a$/, "");
    if (s && !s.endsWith("\r\n")) out.push({ file, level: "error", msg: "Последният ред трябва да завършва с CR LF." });
    return s ? s.replace(/\r\n$/, "").split("\r\n") : [];
  };
  const rows = body(F1, f.d1);
  const base = { doo: 0, upf: 0, zo: 0, tax: 0, civDoo: 0, civUpf: 0, civZo: 0, civTax: 0 };
  const seen = new Set<string>();
  rows.forEach((l, i) => {
    const line = i + 1, p = csv(l);
    if (!p) { out.push({ file: F1, line, level: "error", msg: "Редът не може да се разчете: кавичка без затваряща или текст след кавичка." }); return; }
    const v = p.vals, at = (n: number) => v[n - 1] ?? "";
    if (v.length !== 53) { out.push({ file: F1, line, level: "error", msg: `Редът има ${v.length} полета, а трябва да има 53.` }); return; }
    if (!CP1251_OK.test(l)) out.push({ file: F1, line, level: "error", msg: "Има знаци, които не съществуват в windows-1251." });
    for (const n of D1_TEXT) {
      if (!p.quoted[n - 1]) out.push({ file: F1, line, field: String(n), level: "error", msg: `Поле ${n} е текст и трябва да е в кавички.` });
      if (/[a-zа-я]/.test(at(n))) out.push({ file: F1, line, field: String(n), level: "error", msg: `Поле ${n} („${at(n)}“) трябва да е с главни букви.` });
    }
    for (const n of D1_MONEY) if (!MONEY.test(at(n))) out.push({ file: F1, line, field: String(n), level: "error", msg: `Поле ${n} („${at(n)}“) трябва да е сума като 1234.56, без минус.` });
    if (Number(at(1)) !== month || Number(at(2)) !== year) out.push({ file: F1, line, level: "error", msg: `Месецът е ${at(1)}.${at(2)}, а трябва да е ${month}.${year}.` });
    if (!/^\d{9}(\d{4})?$/.test(at(3))) out.push({ file: F1, line, field: "3", level: "error", msg: `ЕИК „${at(3)}“ трябва да е 9 или 13 цифри.` });
    const egn = at(4), name = `${at(6)} ${at(7)}`.trim();
    if (at(5) === "0" && !egnValid(egn)) out.push({ file: F1, line, field: "4", level: "error", msg: `ЕГН ${egn} на ${name || "лицето"} е невалидно.` });
    if (!at(6)) out.push({ file: F1, line, field: "6", level: "error", msg: "Липсва фамилия." });
    const key = `${egn}/${at(8)}`;
    if (seen.has(key)) out.push({ file: F1, line, level: "error", msg: `${name} е два пъти с един и същ вид осигурен ${at(8)}.` });
    seen.add(key);
    if (p.quoted[27] || !/^\d$/.test(at(28))) out.push({ file: F1, line, field: "28", level: "error", msg: `Поле 28 (пореден номер на квалификационната група по НКПД) трябва да е една цифра без кавички, а е ${p.quoted[27] ? `"${at(28)}"` : `„${at(28)}“`}.` });
    if (!/^\d{4}$/.test(at(31))) out.push({ file: F1, line, field: "31", level: "error", msg: `Поле 31 („${at(31)}“, код за сумирано изчисляване на работното време) трябва да има 4 позиции.` });
    if (!/^\d{9}(\d{1,4})?$/.test(at(53))) out.push({ file: F1, line, field: "53", level: "error", msg: "Поле 53 (флаг за източник) е задължително: ЕИК на подаващия или на разработчика на софтуера (9, 10 или 13 цифри)." });
    if (!/^\d{4}$/.test(at(19))) out.push({ file: F1, line, field: "19", level: "error", msg: `Поле 19 („${at(19)}“) трябва да са 4 цифри: общо дни в осигуряване.` });
    const from = Number(at(9)), to = Number(at(10)), last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (!(from >= 1 && to >= from && to <= last)) out.push({ file: F1, line, field: "9", level: "error", msg: `Периодът от ${at(9)} до ${at(10)} число не е в месеца.` });
    const c = (n: number) => toCents(at(n) || "0.00");
    const b = c(34), r = (pct: number) => Math.round((b * c(pct)) / 10000);
    if (c(49) > c(48)) out.push({ file: F1, line, field: "49", level: "error", msg: `Данъкът (${money(c(49))}) е по-голям от облагаемия доход (${money(c(48))}).` });
    if (c(34) > c(46) + 1 && at(8) !== "12" && at(8) !== "14") out.push({ file: F1, line, field: "34", level: "warn", msg: `Осигурителният доход на ${name} е по-голям от брутното възнаграждение.` });
    const doo = r(35) + r(36) + r(39), upf = r(42) + r(43), zo = r(37) + r(38);
    if (at(8) === "14") { base.civDoo += doo; base.civUpf += upf; base.civZo += zo; base.civTax += c(49); }
    else { base.doo += doo; base.upf += upf; base.zo += zo; base.tax += c(49); }
  });
  if (!f.d6) return out;

  const r6 = body(F6, f.d6);
  if (r6.length !== 1) { out.push({ file: F6, level: "error", msg: `Файлът трябва да има точно един запис, а има ${r6.length}.` }); return out; }
  const p = csv(r6[0]);
  if (!p || p.vals.length !== 59) { out.push({ file: F6, line: 1, level: "error", msg: `Записът трябва да има 59 полета, а има ${p?.vals.length ?? "?"}.` }); return out; }
  const v = p.vals;
  if (!CP1251_OK.test(r6[0])) out.push({ file: F6, line: 1, level: "error", msg: "Има знаци, които не съществуват в windows-1251." });
  if (!/^\d{9}(\d{4})?$/.test(v[0])) out.push({ file: F6, field: "1", level: "error", msg: `ЕИК „${v[0]}“ трябва да е 9 или 13 цифри.` });
  if (rows.length) {
    const eik = csv(rows[0])?.vals[2];
    if (eik && eik !== v[0]) out.push({ file: F6, field: "1", level: "error", msg: "ЕИК в обр. 6 е различен от този в обр. 1." });
  }
  const got = { doo: 0, upf: 0, zo: 0, tax: 0, civDoo: 0, civUpf: 0, civZo: 0, civTax: 0, corr: false };
  for (let b = 0; b < 4; b++) {
    const x = v.slice(6 + b * 13, 19 + b * 13);
    if (!x[4]) continue;
    const a = (i: number) => { const t = x[i]; if (!t) return 0; if (!MONEY.test(t)) { out.push({ file: F6, field: String(7 + b * 13 + i), level: "error", msg: `„${t}“ трябва да е сума като 1234.56.` }); return 0; } return toCents(t); };
    const mm = Number(x[0]), yy = Number(x[1]);
    if (!(mm >= 1 && mm <= 12) || !(yy > 2000)) out.push({ file: F6, field: String(7 + b * 13), level: "error", msg: `Блок ${b + 1}: невалиден месец/година „${x[0]}.${x[1]}“.` });
    if (x[2] && !/^\d{2}\/\d{2}\/\d{4}$/.test(x[2])) out.push({ file: F6, field: String(9 + b * 13), level: "error", msg: `Блок ${b + 1}: датата на плащане „${x[2]}“ трябва да е дд/мм/гггг.` });
    if (x[4] === "5") { got.doo += a(5); got.upf += a(7); got.zo += a(9); got.tax += a(11); }
    else if (x[4] === "8") got.tax += a(11);
    else if (x[4] === "4") { got.civDoo += a(5); got.civUpf += a(7); got.civZo += a(9); got.civTax += a(11) + a(12); }
    else if (x[4] === "6") got.corr = true;
  }
  const cmp = (label: string, want: number, have: number) => {
    if (Math.abs(want - have) > 1) out.push({ file: F6, level: got.corr ? "warn" : "error",
      msg: `${label}: в обр. 6 е ${money(have)}, а по обр. 1 се получава ${money(want)}.${got.corr ? " Има корекции за минали месеци, затова разликата може да е вярна." : " НАП отказва обр. 6, който не съвпада с обр. 1."}` });
  };
  cmp("ДОО", base.doo, got.doo); cmp("Допълнително пенсионно (УПФ)", base.upf, got.upf); cmp("Здравно осигуряване", base.zo, got.zo); cmp("Данък по ЗДДФЛ", base.tax, got.tax);
  if (base.civDoo || got.civDoo) { cmp("ДОО по граждански договори", base.civDoo, got.civDoo); cmp("Данък по граждански договори", base.civTax, got.civTax); }
  return out;
}
