import { employeeNkpd, napCodes } from "./nap-codes";
import "server-only";
// Файлове за Декларация обр. 1 (EMPLyyyy.TXT) и обр. 6 (NRA62007.TXT) по Наредба Н-13.
// Източник: nap-specs.md, раздел 2. Увереност: общите правила (cp1251, запетая, текст в кавички с главни букви,
// CRLF, Ctrl+Z) са [x2]; редът на 53-те полета на обр. 1 и 59-те на обр. 6 е [1] (един вторичен източник, сверен с
// подадени файлове). Значението на полета 26–33 и 51–52 на обр. 1 е НЕПОТВЪРДЕНО. Проверете с програмата на НАП.
import { db } from "./db";
import { payrollMonth } from "./queries";
import { computeMonth, MANAGEMENT_RATES, RATES } from "./payroll";
import { correctionsFor, ensurePayrollExt, loadPayrollInputs, selfInsuredMonth, SELF_RATES } from "./payroll-ext";
import { calcCivil, CIVIL } from "./civil";
import { amt, ddmmyyyy } from "./nap-common";

const CRLF = "\r\n", EOF_MARK = "\x1a";
/** Текст: в кавички, главни букви, без кавички и запетаи вътре. */
const T = (s: string | null | undefined) => `"${String(s ?? "").replace(/[",\r\n]/g, " ").trim().toUpperCase()}"`;
const M = (c: number) => amt(Math.abs(c));
const P = (x: number) => (x * 100).toFixed(2); // процент
const I = (n: number) => String(Math.round(n));

export const D1_FILE = "EMPL2021.TXT"; // името е по версията на спецификацията (2021), не по годината на данните [1]
export const D6_FILE = "NRA62007.TXT"; // UNVERIFIED дали порталът иска и ЕИК в името

function splitName(full: string) {
  const parts = full.trim().split(/\s+/);
  const family = parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? "";
  const initials = parts.slice(0, Math.max(1, parts.length - 1)).map((p) => p[0]).join("");
  return { family, initials };
}

/**
 * correction: файл „корекция“ (поле 52 = 1) за месец (y, m) само за служителите с изплатени по-късно корекции за този месец.
 * Записът се подава наново с общите суми за месеца (първоначалните плюс корекцията). НЕПОТВЪРДЕНО спрямо спецификацията на НАП:
 * кодът 1 и попълването на данъка (данъкът по корекцията е удържан в месеца на изплащане).
 */
export async function payrollFiles(y: number, m: number, opts: { correction?: boolean } = {}) {
  const pg = await db();
  await ensurePayrollExt(pg);
  let { lines } = await payrollMonth(y, m);
  const corrItems = opts.correction ? await correctionsFor(pg, y, m) : [];
  if (opts.correction) {
    const inp = await loadPayrollInputs(pg, y, m);
    const ids = new Set(corrItems.map((i) => i.employee_id));
    const items = [...inp.items, ...corrItems.map((i) => ({ ...i, year: y, month: m, for_year: null, for_month: null }))];
    lines = computeMonth(inp.emps, inp.leaves, y, m, items, inp.opts).filter((l) => ids.has(l.id));
  }
  const co = (await pg.query<{ eik: string; name: string; email: string; phone: string }>("select eik, name, email, phone from settings where id=1")).rows[0];
  const emps = new Map((await pg.query<{ id: number; egn: string; hours: number; start_date: string; end_date: string | null }>(
    "select id, egn, hours, start_date::text, end_date::text from employees")).rows.map((r) => [r.id, r]));
  const nkpd = await employeeNkpd(pg), codes = await napCodes(pg);
  const civ = (await pg.query<{ name: string; egn: string; amount: number; insured: boolean; date: string }>(
    "select name, egn, amount, insured, date::text from civil_contracts where extract(year from date)=$1 and extract(month from date)=$2 order by id", [y, m])).rows;
  const run = (await pg.query<{ paid_on: string | null }>("select paid_on::text from payroll_runs where year=$1 and month=$2", [y, m])).rows[0];
  const first = `${y}-${String(m).padStart(2, "0")}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const mm = String(m).padStart(2, "0");
  const idType = (egn: string) => (/^\d{10}$/.test(egn) ? "0" : "2");

  // ---------- обр. 1: един ред на лице и вид осигурен ----------
  const recs: string[] = [];
  for (const l of lines) {
    const e = emps.get(l.id);
    if (!e) continue;
    const { family, initials } = splitName(l.name);
    const from = Number((e.start_date > first ? e.start_date : first).slice(8)), to = Number((e.end_date && e.end_date < last ? e.end_date : last).slice(8));
    // дни в осигуряване: с вноски, болнични, отпуск за дете и неплатен отпуск до 30 дни в годината (над тях не са осигурени)
    const paidDays = l.worked + l.paidLeave + (l.otherPaid ?? 0), unpaidStaj = l.unpaidStaj ?? l.unpaid;
    const daysIns = paidDays + l.sick + (l.child ?? 0) + unpaidStaj;
    const sickEmp = l.sick - l.sickNoi;
    const taxable = l.gross - l.notTaxable - l.empTotal;
    // договор за управление и контрол: вид осигурен 10, без законоустановено/договорено време (позиции 3–4 = 0), без безработица
    // ставките, с които е изчислен редът (по години, родени преди 1960 г., ТЗПБ на фирмата)
    const mg = l.contractType === "management", R = l.rates ?? (mg ? MANAGEMENT_RATES : RATES);
    const f = [
      I(m), I(y), T(co.eik), T(e.egn), idType(e.egn), T(family), T(initials), mg ? "10" : "01",
      I(from), I(to), "0", "0", "0", "0", "0", "0", "0", "0",
      T(String(Math.min(9999, daysIns)).padStart(4, "0")), // 19 дни в осигуряване – общо (Character =4)
      // 20 дни с вноски, 21 временна неработоспособност (вкл. бременност и раждане), 22 отглеждане на дете, 23 без вноски за стаж,
      // 24 неплатен отпуск, зачетен за стаж, 25 ВН за сметка на работодателя. НЕПОТВЪРДЕНО: къде отиват дните за бременност и раждане.
      I(paidDays), I(l.sick), I(l.child ?? 0), "0", I(unpaidStaj), I(sickEmp),
      I(mg ? 0 : paidDays * e.hours), "0" /* 27 часове извънреден труд */, ((nkpd.get(l.id) ?? "").replace(/\D/g, "").slice(0, 1) || "0") /* 28 пореден № на квалификационната група (=1 цифра, първата от кода по НКПД), без кавички */, T(codes.kid) /* 29 КИД */, "01" /* 30 пореден № на основната дейност (=2) */, T("0000") /* 31 сумирано изчисляване, 4 позиции */,
      M(0), M(0), M(l.base),
      P(R.employer.doo), P(R.employee.doo), P(R.employer.zo), P(R.employee.zo), P(R.employer.tzpb),
      M(0), M(0), P(R.employer.dzpo), P(R.employee.dzpo), M(0), M(0),
      M(l.gross), M(0), M(taxable), M(l.tax), M(l.net - l.sickEmployer), "0", opts.correction ? "1" : "0", T(co.eik) /* 53 флаг за източник: ЕИК на подаващия/разработчика */,
    ];
    if (f.length !== 53) throw new Error(`обр. 1: ${f.length} полета вместо 53`);
    recs.push(f.join(","));
  }
  // граждански договори с осигуряване: вид осигурен 14
  for (const c of opts.correction ? [] : civ.filter((c) => c.insured)) {
    const x = calcCivil(c.amount, true);
    const { family, initials } = splitName(c.name);
    const d = Number(c.date.slice(8));
    const f = [
      I(m), I(y), T(co.eik), T(c.egn), idType(c.egn), T(family), T(initials), "14",
      I(d), I(d), "0", "0", "0", "0", "0", "0", "0", "0",
      T("0000"), "0", "0", "0", "0", "0", "0", "0", "0", "0", T(""), "01", T("0000"),
      M(0), M(0), M(x.base),
      P(CIVIL.employer.pension), P(CIVIL.employee.pension), P(CIVIL.employer.zo), P(CIVIL.employee.zo), M(0),
      M(0), M(0), P(CIVIL.employer.dzpo), P(CIVIL.employee.dzpo), M(0), M(0),
      M(c.amount), M(0), M(x.taxable - x.empTotal), M(x.tax), M(x.net), "0", "0", T(co.eik),
    ];
    if (f.length !== 53) throw new Error(`обр. 1: ${f.length} полета вместо 53`);
    recs.push(f.join(","));
  }
  const d1 = recs.map((r) => r + CRLF).join("") + EOF_MARK;

  // ---------- обр. 6: един запис, 59 полета ----------
  const S = (k: "empDoo" | "erDoo" | "erTzpb" | "empDzpo" | "erDzpo" | "empZo" | "erZo" | "tax") => lines.reduce((t, l) => t + l[k], 0);
  const cx = civ.map((c) => calcCivil(c.amount, c.insured));
  const C = (fn: (x: ReturnType<typeof calcCivil>) => number) => cx.reduce((t, x) => t + fn(x), 0);
  const payDate = ddmmyyyy(run?.paid_on ?? "");
  const blank = Array(13).fill("");
  const a = (c: number) => (c ? amt(c) : "");
  const block = (kind: string, doo: number, upf: number, zo: number, tax: number, advTax: number) =>
    [mm, I(y), payDate, "0", kind, a(doo), "", a(upf), "", a(zo), "", a(tax), a(advTax)];
  const blocks: string[][] = [];
  // корекции за минали месеци, изплатени с тези заплати: вноските се посочват за месеца, за който се отнасят
  const paidCorr = (await loadPayrollInputs(pg, y, m)).items.filter((i) => i.corr);
  const corrBy = new Map<string, { doo: number; upf: number; zo: number }>();
  for (const i of paidCorr) {
    const k = `${i.for_year}-${String(i.for_month).padStart(2, "0")}`, c = i.corr!, v = corrBy.get(k) ?? { doo: 0, upf: 0, zo: 0 };
    v.doo += (c.empDoo ?? 0) + (c.erDoo ?? 0) + (c.erTzpb ?? 0); v.upf += (c.empDzpo ?? 0) + (c.erDzpo ?? 0); v.zo += (c.empZo ?? 0) + (c.erZo ?? 0);
    corrBy.set(k, v);
  }
  const cDoo = [...corrBy.values()].reduce((t, v) => t + v.doo, 0), cUpf = [...corrBy.values()].reduce((t, v) => t + v.upf, 0), cZo = [...corrBy.values()].reduce((t, v) => t + v.zo, 0);
  if (opts.correction) { /* обр. 6 за корекцията се подава в месеца на изплащане (блок за минал месец по-долу) */ }
  else if (lines.length) blocks.push(block("5", S("empDoo") + S("erDoo") + S("erTzpb") - cDoo, S("empDzpo") + S("erDzpo") - cUpf, S("empZo") + S("erZo") - cZo, 0, 0));
  if (!opts.correction) for (const [k, v] of [...corrBy].slice(0, 2)) {
    const [cy, cm] = k.split("-");
    // НЕПОТВЪРДЕНО: блок с месеца, за който е корекцията, вид плащане 6 (доход, изплатен след 25-о число на следващия месец)
    blocks.push([cm, cy, payDate, "0", "6", a(v.doo), "", a(v.upf), "", a(v.zo), "", "", ""]);
  }
  if (!opts.correction && lines.length && S("tax")) blocks.push(block("8", 0, 0, 0, S("tax"), 0));
  if (!opts.correction && civ.length) blocks.push(block("4", C((x) => x.empPension + x.erPension), C((x) => x.empDzpo + x.erDzpo), C((x) => x.empZo + x.erZo), 0, C((x) => x.tax)));
  blocks.splice(4);
  while (blocks.length < 4) blocks.push(blank);
  const q = (s: string) => (s ? T(s) : "");
  const f6 = [q(co.eik), q(co.name), "0" /* 3 член на осигурителна каса */, q(co.email), q(co.phone), "", ...blocks.flat(), q("")];
  if (f6.length !== 59) throw new Error(`обр. 6: ${f6.length} полета вместо 59`);
  const d6 = f6.join(",") + CRLF + EOF_MARK;
  return { d1, d6, count: recs.length, corrections: corrItems.length };
}

/**
 * Декларация обр. 1 за самоосигуряващи се (вид осигурен 12) за месеца. Самоосигуряващият се е осигурител сам на себе си:
 * в поле 3 е неговото ЕГН. НЕПОТВЪРДЕНО: попълването на полетата за дните и процентите спрямо спецификацията на НАП.
 */
export async function selfInsuredFile(y: number, m: number) {
  const pg = await db();
  const { people } = await selfInsuredMonth(pg, y, m);
  const eik = (await pg.query<{ eik: string }>("select eik from settings where id=1")).rows[0]?.eik ?? "";
  const recs = people.filter((p) => p.saved).map((p) => {
    const { family, initials } = splitName(p.name);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const f = [
      I(m), I(y), T(p.egn), T(p.egn), /^\d{10}$/.test(p.egn) ? "0" : "2", T(family), T(initials), "12",
      "1", I(last), "0", "0", "0", "0", "0", "0", "0", "0",
      T(String(last).padStart(4, "0")), "0", "0", "0", "0", "0", "0", "0", "0", "0", T(""), "01", T("0000"),
      M(0), M(0), M(p.x.base),
      P(SELF_RATES.pension + (p.ozm ? SELF_RATES.ozm : 0)), M(0), P(SELF_RATES.zo), M(0), M(0),
      M(0), M(0), P(SELF_RATES.dzpo), M(0), M(0), M(0),
      M(0), M(0), M(0), M(0), M(0), "0", "0", T(eik),
    ];
    if (f.length !== 53) throw new Error(`обр. 1: ${f.length} полета вместо 53`);
    return f.join(",");
  });
  return { d1: recs.map((r) => r + CRLF).join("") + EOF_MARK, count: recs.length };
}
