// ---------- Ставки по години ----------
// Всяка година има свои ставки. Старите месеци се смятат със ставките на своята година, а новата година
// се добавя тук (или от екрана „Ставки по години“, който записва промени в базата и те са с предимство).
//
// ДОО за родени след 1959 г. (III категория): пенсии 14,8% (работодател 8,22 / лице 6,58), общо заболяване и
// майчинство 3,5% (2,1 / 1,4), безработица 1% (0,6 / 0,4) => работодател 10,92%, лице 8,38%. ТЗПБ е отделно (0,4–1,1% по КИД).
// Родени преди 1960 г.: без ДЗПО, пенсии 19,8% (11,02 / 8,78) => работодател 13,72%, лице 10,58%.
// ДЗПО (втора пенсия): 5% (2,8 / 2,2). ЗО: 8% (4,8 / 3,2). Данък: 10%.
export type Rates = { employee: { doo: number; dzpo: number; zo: number }; employer: { doo: number; tzpb: number; dzpo: number; zo: number } };
export type YearRates = {
  year: number;
  std: Rates;             // родени след 1959 г.
  old: Rates;             // родени преди 1960 г. (без ДЗПО)
  unemployment: { employee: number; employer: number }; // махат се при договор за управление
  maxInsurable: number;   // максимален осигурителен доход, центове
  minWage: number;        // минимална работна заплата, центове
  incomeTax: number;
  /** Минимален осигурителен доход (МОД) по квалификационни групи по НКПД ("1"–"9") за основната дейност на фирмата, центове. */
  mod?: Record<string, number>;
  /** Месечно облекчение за лица с ТЕЛК 50% и повече (чл. 18 ЗДДФЛ: 7 920 лв. годишно = 337,45 € на месец), центове. */
  telkMonthly?: number;
  verified: boolean;      // проверени ли са от счетоводител
  note?: string;
};
const STD: Rates = { employee: { doo: 0.0838, dzpo: 0.022, zo: 0.032 }, employer: { doo: 0.1092, tzpb: 0.004, dzpo: 0.028, zo: 0.048 } };
const OLD: Rates = { employee: { doo: 0.1058, dzpo: 0, zo: 0.032 }, employer: { doo: 0.1372, tzpb: 0.004, dzpo: 0, zo: 0.048 } };
export const DEFAULT_YEAR_RATES: Record<number, YearRates> = {
  // 2025: в левове 4 130 лв. максимален доход и 1 077 лв. МРЗ (тук в евро по фиксирания курс 1,95583)
  2025: { year: 2025, std: STD, old: OLD, unemployment: { employee: 0.004, employer: 0.006 }, maxInsurable: 211164, minWage: 55066, incomeTax: 0.1, verified: false },
  2026: { year: 2026, std: STD, old: OLD, unemployment: { employee: 0.004, employer: 0.006 }, maxInsurable: 211164, minWage: 62020, incomeTax: 0.1, verified: false,
    note: "Максималният доход е 2 111,64 € до юли и 2 300 € от август. Проверете и останалите ставки за съответния период." },
};
/** Ставките за годината: записаните в базата, иначе вградените, иначе тези на последната известна година. */
export function ratesFor(year: number, overrides: Record<number, YearRates> = {}, month = 1): YearRates {
  if (overrides?.[year]) return overrides[year];
  if (DEFAULT_YEAR_RATES[year]) return year === 2026 && month >= 8 ? { ...DEFAULT_YEAR_RATES[year], maxInsurable: 230000 } : DEFAULT_YEAR_RATES[year];
  const known = Object.keys(DEFAULT_YEAR_RATES).map(Number).sort();
  const pick = year < known[0] ? known[0] : known[known.length - 1];
  return { ...DEFAULT_YEAR_RATES[pick], year, verified: false, note: `Няма ставки за ${year} г. Използвани са тези за ${pick} г.` };
}
/** Ставките, приложени за служител: според годината на раждане, договора и ТЗПБ на фирмата. */
export function ratesForPerson(Y: YearRates, o: { old?: boolean; management?: boolean; tzpb?: number } = {}): Rates {
  const b = o.old ? Y.old : Y.std;
  const R: Rates = { employee: { ...b.employee }, employer: { ...b.employer, tzpb: o.tzpb ?? b.employer.tzpb } };
  if (o.management) {
    R.employee.doo = +(R.employee.doo - Y.unemployment.employee).toFixed(4);
    R.employer.doo = +(R.employer.doo - Y.unemployment.employer).toFixed(4);
  }
  return R;
}
/** Роден ли е преди 1960 г. (по ЕГН: месецът +40 значи след 1999 г., +20 значи 1800–1899 г.). */
export function bornBefore1960(egn?: string | null): boolean {
  if (!egn || !/^\d{10}$/.test(egn)) return false;
  const yy = Number(egn.slice(0, 2)), mm = Number(egn.slice(2, 4));
  const year = mm > 40 ? 2000 + yy : mm > 20 ? 1800 + yy : 1900 + yy;
  return year < 1960;
}

/** Ставките за текущата година, за старите места в кода (граждански договори, самоосигуряващи се, годишен данък). */
const CUR = ratesFor(new Date().getFullYear(), {}, new Date().getMonth() + 1);
export const RATES = { employee: CUR.std.employee, employer: CUR.std.employer, incomeTax: CUR.incomeTax, maxInsurable: CUR.maxInsurable };

export type PayLine = {
  gross: number; base: number;
  empDoo: number; empDzpo: number; empZo: number; empTotal: number;
  tax: number; net: number;
  erDoo: number; erTzpb: number; erDzpo: number; erZo: number; erTotal: number;
  cost: number;
};

const r = (n: number) => Math.round(n);

/**
 * Договор за управление и контрол (вид осигурен 10, чл. 4, ал. 1, т. 7 КСО): осигуряват се за всички рискове без безработица.
 * ПРЕДПОЛОЖЕНИЕ: от ДОО са махнати само вноските за фонд „Безработица“ (0,6% работодател и 0,4% лице), останалото е като за
 * трудов договор. Проверете с действащия ЗБДОО за годината.
 */
export const MANAGEMENT_RATES: Rates = ratesForPerson(CUR, { management: true });

/** Части от брутото, които не са осигурителен доход (notInsurable) или не са облагаем доход (notTaxable). */
export type PayOpts = { notInsurable?: number; notTaxable?: number; taxRelief?: number; rates?: Rates; max?: number; min?: number; incomeTax?: number; extra?: Partial<Record<"empDoo" | "empDzpo" | "empZo" | "erDoo" | "erTzpb" | "erDzpo" | "erZo", number>> };

export function calcPay(gross: number, o: PayOpts = {}): PayLine {
  const R = o.rates ?? RATES, x = o.extra ?? {};
  const max = o.max ?? RATES.maxInsurable;
  // осигурителният доход е поне минималният (МОД за отработените дни), но не над максималния
  const base = Math.max(0, Math.min(Math.max(gross - (o.notInsurable ?? 0), o.min ?? 0), max));
  const empDoo = r(base * R.employee.doo) + (x.empDoo ?? 0), empDzpo = r(base * R.employee.dzpo) + (x.empDzpo ?? 0), empZo = r(base * R.employee.zo) + (x.empZo ?? 0);
  const empTotal = empDoo + empDzpo + empZo;
  const tax = Math.max(0, r((gross - (o.notTaxable ?? 0) - empTotal - (o.taxRelief ?? 0)) * (o.incomeTax ?? RATES.incomeTax)));
  const net = gross - empTotal - tax;
  const erDoo = r(base * R.employer.doo) + (x.erDoo ?? 0), erTzpb = r(base * R.employer.tzpb) + (x.erTzpb ?? 0), erDzpo = r(base * R.employer.dzpo) + (x.erDzpo ?? 0), erZo = r(base * R.employer.zo) + (x.erZo ?? 0);
  const erTotal = erDoo + erTzpb + erDzpo + erZo;
  return { gross, base, empDoo, empDzpo, empZo, empTotal, tax, net, erDoo, erTzpb, erDzpo, erZo, erTotal, cost: gross + erTotal };
}

// ---- Месечно изчисление с отпуски и болнични (опростено) ----
/** Вид договор: трудов, за управление и контрол, самоосигуряващ се (без заплата, само осигуровки). */
export type ContractType = "labour" | "management" | "self";
export const CONTRACT_TYPES: Record<ContractType, string> = { labour: "Трудов договор", management: "Договор за управление и контрол", self: "Самоосигуряващ се (без заплата)" };
export type EmpIn = { id: number; name: string; egn?: string | null; gross: number; start_date: string; end_date?: string | null; prior_months?: number; class_pct?: number; contract_type?: ContractType | null;
  nkpd?: string | null; hours?: number | null; telk_from?: string | null; telk_to?: string | null };
/** Облекчение по чл. 18 ЗДДФЛ, ако няма записано за годината. ЗА ПРОВЕРКА: сумата в евро след смяната на валутата. */
export const TELK_MONTHLY_DEFAULT = 33745;
/** Вноските, които корекция за минал месец добавя към осигуровките (разликата спрямо вече декларираното). */
export type CorrDelta = NonNullable<PayOpts["extra"]>;
/**
 * Бонус, удръжка или аванс за месеца.
 * taxable/insurable: дали е облагаем и осигурителен доход (по подразбиране да); exempt: сума от него, която не е нито облагаема,
 * нито осигурителна (ваучери за храна до лимита); in_kind: дава се в натура и не се превежда по сметка;
 * tax_adj: корекция на удържания данък (годишно преизчисляване), сумата е със знак;
 * for_year/for_month: корекция за минал месец, corr: допълнителните вноски за онзи месец.
 */
export type PayItem = { id?: number; employee_id: number; year: number; month: number; kind: "bonus" | "deduction" | "advance"; amount: number; note?: string; payment_id?: number | null;
  type_id?: number | null; taxable?: boolean | null; insurable?: boolean | null; exempt?: number | null; in_kind?: boolean | null; tax_adj?: boolean | null;
  for_year?: number | null; for_month?: number | null; corr?: CorrDelta | null };
export const ITEM_KINDS = { bonus: "Бонус / премия", deduction: "Удръжка (запор, щета и др.)", advance: "Аванс" } as const;
/** Брой дни според началото на непрекъснатата неработоспособност. */
export const sickEmployerDays = (from: string) => from < "2024-01-01" ? 3 : 2;

/**
 * Видове отсъствия.
 * - paid: платен годишен отпуск (чл. 155 КТ), плаща фирмата по средното възнаграждение (чл. 177).
 * - other_paid: друг платен отпуск, който не намалява годишния (чл. 157 – сватба, кръводаряване, смърт на близък, съд; чл. 169 – учебен).
 * - unpaid: неплатен отпуск (чл. 160). До 30 работни дни в годината се зачитат за стаж без вноски, над тях не.
 * - sick: болничен лист. Причината решава кой плаща: при общо заболяване (и карантина) първите дни плаща
 *   фирмата (70%), останалите НОИ. При трудова злополука, професионална болест, гледане на болен, бременност и раждане плаща НОИ от първия ден.
 * - child: отпуск за отглеждане на дете до 2 г. (чл. 164), за бащата при раждане (чл. 163, ал. 8), при осиновяване. Плаща НОИ.
 */
export type LeaveKind = "paid" | "other_paid" | "unpaid" | "sick" | "child";
export const LEAVE_KINDS: Record<LeaveKind, { label: string; short: string; tone: "amber" | "sky" | "slate" | "red" | "violet"; payer: string }> = {
  paid: { label: "Платен годишен отпуск", short: "Платен отпуск", tone: "amber", payer: "Плаща фирмата по средното дневно брутно (чл. 177 КТ)." },
  other_paid: { label: "Друг платен отпуск (чл. 157, чл. 169 КТ)", short: "Друг платен", tone: "sky", payer: "Плаща фирмата по средното дневно брутно. Не намалява годишния отпуск." },
  unpaid: { label: "Неплатен отпуск", short: "Неплатен", tone: "slate", payer: "Не се плаща. До 30 работни дни в годината се зачитат за стаж." },
  sick: { label: "Болничен лист", short: "Болничен", tone: "red", payer: "При общо заболяване първите 2 работни дни плаща фирмата (70%) при приложимите условия. За болнични преди 2024 г. се прилага предишното правило." },
  child: { label: "Отпуск за дете (чл. 164, чл. 163, ал. 8 КТ)", short: "За дете", tone: "violet", payer: "Плаща НОИ. Фирмата не начислява заплата за тези дни." },
};
export const SICK_REASONS = ["общо заболяване", "карантина", "трудова злополука", "професионална болест", "гледане на болен член от семейството", "бременност и раждане"];
export const CHILD_REASONS = ["отглеждане на дете до 2 г. (чл. 164)", "баща при раждане на дете (чл. 163, ал. 8)", "баща до 8 г. на детето (чл. 164в)", "осиновяване (чл. 164б)"];
/** При кои причини плаща работодателят. ПРЕДПОЛОЖЕНИЕ за карантината (по режима на общото заболяване). */
export const employerPaysSick = (reason?: string | null) => !reason || reason === "общо заболяване" || reason === "карантина";
export type LeaveIn = { employee_id: number; kind: LeaveKind; date_from: string; date_to: string; sick_reason?: string | null };
/** Началото на всеки непрекъснат период, включително вече подадени листове. */
export function sickEpisodeStarts<T extends LeaveIn>(leaves: T[]): Map<T, string> {
  const starts = new Map<T, string>();
  const ends = new Map<number, { start: string; end: string }>();
  for (const l of leaves.filter((x) => x.kind === "sick").slice().sort((a, b) => a.date_from.localeCompare(b.date_from))) {
    const prev = ends.get(l.employee_id);
    const next = prev ? new Date(new Date(prev.end + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10) : "";
    const episode = prev && l.date_from <= next ? { start: prev.start, end: l.date_to > prev.end ? l.date_to : prev.end } : { start: l.date_from, end: l.date_to };
    ends.set(l.employee_id, episode);
    starts.set(l, episode.start);
  }
  return starts;
}
/** Първите n работни дни от датата нататък. */
export function firstWorkdays(from: string, n: number): string[] {
  const out: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); out.length < n && out.length < 400; d = new Date(d.getTime() + 864e5)) if (isWorkday(d)) out.push(iso(d));
  return out;
}
/** Неплатен отпуск, зачитан за стаж в годината (работни дни). */
export const UNPAID_STAJ_DAYS = 30;

// ---- Официални празници (чл. 154 КТ) ----
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Православен Великден (юлианско изчисление + 13 дни). */
export function orthodoxEaster(y: number): Date {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day + 13));
}
const holidayCache = new Map<number, Map<string, string>>();
/** Почивни дни за годината: дата -> име. Ако празник се падне в събота или неделя, първият работен ден след него е почивен (без Великден). */
export function holidays(y: number): Map<string, string> {
  const hit = holidayCache.get(y); if (hit) return hit;
  const fixed: [string, string][] = [["01-01", "Нова година"], ["03-03", "Освобождението на България"], ["05-01", "Ден на труда"], ["05-06", "Гергьовден"],
    ["05-24", "Ден на светите Кирил и Методий"], ["09-06", "Съединението"], ["09-22", "Независимостта"], ["12-24", "Бъдни вечер"], ["12-25", "Коледа"], ["12-26", "Коледа"]];
  const map = new Map<string, string>();
  for (const [md, name] of fixed) map.set(`${y}-${md}`, name);
  const easter = orthodoxEaster(y);
  for (const [off, name] of [[-2, "Велики петък"], [-1, "Велика събота"], [0, "Великден"], [1, "Великден"]] as const) map.set(iso(new Date(easter.getTime() + off * 864e5)), name);
  // пренасяне на почивката
  for (const [md, name] of fixed) {
    const d = new Date(`${y}-${md}T00:00:00Z`);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
      let n = new Date(d.getTime() + 864e5);
      while (n.getUTCDay() === 0 || n.getUTCDay() === 6 || map.has(iso(n))) n = new Date(n.getTime() + 864e5);
      map.set(iso(n), `Почивен ден (${name})`);
    }
  }
  holidayCache.set(y, map);
  return map;
}
export const isWorkday = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !holidays(d.getUTCFullYear()).has(iso(d));
export function holidaysInMonth(y: number, m: number) {
  return [...holidays(y).entries()].filter(([d]) => d.startsWith(`${y}-${String(m).padStart(2, "0")}`) && isWeekday(d)).sort();
}
const isWeekday = (d: string) => { const x = new Date(d + "T00:00:00Z").getUTCDay(); return x !== 0 && x !== 6; };
export function workdaysBetween(from: string, to: string) {
  let n = 0;
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d = new Date(d.getTime() + 864e5)) if (isWorkday(d)) n++;
  return n;
}
const monthRange = (y: number, m: number) => [new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10), new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)] as const;

export type MonthLine = PayLine & { id: number; name: string; contractType: ContractType; rates: Rates; old: boolean; leaveAvg: number; leaveAdj: number; year: number; notTaxable: number; notInsurable: number; inKind: number; corrections: number; taxAdj: number; contract: number; classPct: number; classYears: number; classAmt: number; bonus: number; deductions: number; advance: number; payable: number;
  workdays: number; worked: number; paidLeave: number; unpaid: number; sick: number; sickEmployer: number; sickNoi: number; note: string;
  /** дни друг платен отпуск, дни за дете (НОИ), неплатен отпуск, зачетен за стаж, МОД за месеца (0 ако не е приложен), предупреждения */
  otherPaid?: number; child?: number; unpaidStaj?: number; modFloor?: number; warn?: string; telkRelief?: number;
  /** Отделна здравна вноска по чл. 40, ал. 1, т. 5 ЗЗО (предварителна). */
  healthLeaveBase?: number; healthLeaveContribution?: number };

/** Години трудов стаж към началото на месеца (стаж преди постъпване + в тази фирма). */
export function seniorityYears(e: EmpIn, y: number, m: number) {
  const [sy, sm, sd] = e.start_date.split("-").map(Number);
  const here = Math.max(0, (y * 12 + m) - (sy * 12 + sm) - (sd > 1 ? 1 : 0));
  return Math.floor(((e.prior_months ?? 0) + here) / 12);
}

/**
 * Настройки на изчислението. rates: ставките за годината (по подразбиране ratesFor(y)); tzpb: ставката ТЗПБ на фирмата;
 * avgDaily: среднодневното брутно за последния месец с поне 10 отработени дни (за платения отпуск по чл. 177 КТ).
 */
export type MonthOpts = { rates?: YearRates; tzpb?: number; avgDaily?: Map<number, number> };

export function computeMonth(emps: EmpIn[], leaves: LeaveIn[], y: number, m: number, items: PayItem[] = [], opts: MonthOpts = {}): MonthLine[] {
  const [first, last] = monthRange(y, m);
  const Y = opts.rates ?? ratesFor(y, {}, m);
  const wd = workdaysBetween(first, last);
  // самоосигуряващите се нямат заплата: осигуровките им са в отделна справка
  return emps.filter((e) => e.contract_type !== "self" && e.start_date <= last && (!e.end_date || e.end_date >= first)).map((e) => {
    const mgmt = e.contract_type === "management";
    const startFrom = e.start_date > first ? e.start_date : first;
    let notYet = workdaysBetween(first, startFrom) - (e.start_date > first ? 1 : 0);
    // след прекратяване: дните до края на месеца не се плащат
    const after = e.end_date && e.end_date < last ? workdaysBetween(new Date(new Date(e.end_date + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10), last) : 0;
    notYet = Math.max(0, notYet) + after;
    const days: Record<LeaveKind, number> = { paid: 0, other_paid: 0, unpaid: 0, sick: 0, child: 0 };
    const mineLv = leaves.filter((l) => l.employee_id === e.id);
    let sickEmpDays = 0, unpaidBefore = 0, healthChildDays = 0;
    const sickStarts = sickEpisodeStarts(mineLv);
    for (const l of mineLv) {
      const kind: LeaveKind = (l.kind in days ? l.kind : "unpaid") as LeaveKind;
      const a = l.date_from > first ? l.date_from : first, b = l.date_to < last ? l.date_to : last;
      if (a <= b) days[kind] += workdaysBetween(a, b);
      if (kind === "child" && a <= b && /чл\. 164(?:б|в)?(?:\)|\s|$)/.test(l.sick_reason ?? "")) healthChildDays += workdaysBetween(a, b);
      // Първите работни дни на непрекъснатия период, включително когато започва в предходен месец.
      if (kind === "sick" && !mgmt && employerPaysSick(l.sick_reason))
        sickEmpDays += firstWorkdays(sickStarts.get(l)!, sickEmployerDays(sickStarts.get(l)!)).filter((d) => d >= first && d <= last && d >= l.date_from && d <= l.date_to).length;
      // неплатен отпуск по-рано в годината (за лимита от 30 дни, зачитани за стаж)
      if (kind === "unpaid") {
        const ys = `${y}-01-01`, before = new Date(new Date(first + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10);
        const a2 = l.date_from > ys ? l.date_from : ys, b2 = l.date_to < before ? l.date_to : before;
        if (m > 1 && a2 <= b2) unpaidBefore += workdaysBetween(a2, b2);
      }
    }
    // по договор за управление няма платен отпуск по КТ: такива дни не намаляват възнаграждението
    if (mgmt) { days.paid = 0; days.other_paid = 0; }
    const unpaidStaj = Math.max(0, Math.min(days.unpaid, UNPAID_STAJ_DAYS - unpaidBefore));
    // класа за прослужено време (минимум 0,6% на година по Наредбата за структурата и организацията на заплатата); не се дължи по договор за управление
    const classPct = mgmt ? 0 : e.class_pct ?? 0.6, classYears = mgmt ? 0 : seniorityYears(e, y, m);
    const classAmt = Math.round((e.gross * classPct * classYears) / 100);
    const base = e.gross + classAmt;
    const daily = base / wd;
    // Възнаграждението е осигурителен доход, но не е облагаем доход по ЗДДФЛ.
    const sickEmployer = Math.round(daily * 0.7 * sickEmpDays);
    const mine = items.filter((i) => i.employee_id === e.id && i.year === y && i.month === m);
    const earn = mine.filter((i) => i.kind === "bonus");
    const taxAdjItems = mine.filter((i) => i.tax_adj);
    const sumK = (k: PayItem["kind"]) => mine.filter((i) => i.kind === k && !i.tax_adj).reduce((t, i) => t + i.amount, 0);
    const bonus = earn.reduce((t, i) => t + i.amount, 0), deductions = sumK("deduction"), advance = sumK("advance");
    // необлагаеми/неосигурителни части от начисленията
    let notInsurable = 0, notTaxable = 0, inKind = 0, corrections = 0;
    const extra: CorrDelta = {};
    for (const i of earn) {
      const ex = Math.min(i.amount, Math.max(0, i.exempt ?? 0)), rest = i.amount - ex;
      notInsurable += ex; notTaxable += ex;
      if (i.insurable === false) notInsurable += rest;
      if (i.taxable === false) notTaxable += rest;
      if (i.in_kind) inKind += i.amount;
      if (i.for_year && i.for_month && (i.for_year !== y || i.for_month !== m)) {
        // корекция за минал месец: осигуровките са за онзи месец (вече изчислени като разлика), не за текущия
        corrections += i.amount;
        if (i.insurable !== false) notInsurable += rest;
        for (const [k, v] of Object.entries(i.corr ?? {})) extra[k as keyof CorrDelta] = (extra[k as keyof CorrDelta] ?? 0) + (v ?? 0);
      }
    }
    const taxAdj = taxAdjItems.reduce((t, i) => t + i.amount, 0);
    // платен отпуск (чл. 177 КТ): по среднодневното брутно за последния месец с поне 10 отработени дни, ако е по-високо
    // от днешната дневна ставка (напр. заради бонуси или извънреден труд); при увеличена заплата остава новата ставка
    const avg = opts.avgDaily?.get(e.id) ?? 0;
    const paidAll = days.paid + days.other_paid;
    const leaveAvg = !mgmt && paidAll && avg > daily ? avg : 0;
    const leaveAdj = leaveAvg ? Math.round((leaveAvg - daily) * paidAll) : 0;
    const gross = Math.max(0, Math.round(base - daily * (days.unpaid + days.sick + days.child + Math.max(0, notYet)))) + bonus + leaveAdj;
    const worked = Math.max(0, wd - paidAll - days.unpaid - days.sick - days.child - Math.max(0, notYet));
    const notes: string[] = [], warns: string[] = [];
    if (mgmt) notes.push("договор за управление");
    if (days.sick) notes.push(`${days.sick} дни болничен`);
    if (days.child) notes.push(`${days.child} дни отпуск за дете (НОИ)`);
    if (days.paid) notes.push(`${days.paid} дни платен отпуск`);
    if (days.other_paid) notes.push(`${days.other_paid} дни друг платен отпуск`);
    if (days.unpaid) notes.push(`${days.unpaid} дни неплатен отпуск${unpaidStaj < days.unpaid ? `, ${days.unpaid - unpaidStaj} от тях над 30-те дни в годината (не се зачитат за стаж)` : ""}`);
    if (e.start_date > first) notes.push(`започна на ${Number(e.start_date.slice(8))}-о число`);
    if (after > 0) notes.push(`договорът е прекратен на ${Number(e.end_date!.slice(8))}-о число`);
    if (bonus - corrections) notes.push("бонус");
    if (corrections) notes.push("корекция за минал месец");
    if (taxAdj) notes.push("преизчислен годишен данък");
    if (leaveAdj) notes.push("отпуск по средно възнаграждение");
    const old = bornBefore1960(e.egn);
    if (old) notes.push("роден преди 1960 г., без втора пенсия");
    const rates = ratesForPerson(Y, { old, management: mgmt, tzpb: opts.tzpb });
    // минимален осигурителен доход: МОД за групата по НКПД (при договор за управление група 1), не по-малко от МРЗ,
    // пропорционално на дните с вноски (отработени и платен отпуск). ЗА ПРОВЕРКА: при непълно работно време не се намалява по часове.
    const group = mgmt ? "1" : (e.nkpd ?? "").replace(/\D/g, "").slice(0, 1);
    const modMonth = Math.max(Y.minWage, (group && Y.mod?.[group]) || 0);
    const insDays = worked + paidAll + sickEmpDays;
    const modFloor = insDays > 0 ? Math.round((modMonth * insDays) / wd) : 0;
    // ТЕЛК 50%+: облекчението се прилага всеки месец, ако решението важи през месеца и служителят е подал декларация (чл. 18, ал. 3)
    const telk = e.telk_from && e.telk_from <= last && (!e.telk_to || e.telk_to >= first);
    const telkRelief = telk ? Math.min(Y.telkMonthly ?? TELK_MONTHLY_DEFAULT, Math.max(0, gross - notTaxable)) : 0;
    if (telkRelief) notes.push("данъчно облекчение ТЕЛК");
    const pay0 = calcPay(gross + sickEmployer, { notInsurable, notTaxable: notTaxable + sickEmployer, taxRelief: telkRelief, rates, extra, max: Y.maxInsurable, min: modFloor, incomeTax: Y.incomeTax });
    const modApplied = pay0.base > Math.min(Math.max(0, gross + sickEmployer - notInsurable), Y.maxInsurable);
    if (modApplied) notes.push(`осигуровки върху минималния осигурителен доход ${(modFloor / 100).toFixed(2).replace(".", ",")} €`);
    const hours = e.hours && e.hours > 0 && e.hours < 8 ? e.hours : 8;
    if (!mgmt && e.gross < Math.round((Y.minWage * hours) / 8)) warns.push(`Заплатата по договор е под минималната за ${y} г. (${(Y.minWage / 100).toFixed(2).replace(".", ",")} € при 8 часа)`);
    // Към 2026 г. минимумът за самоосигуряващите се се променя от 1 август.
    // Други години и договори изискват отделна нормативна настройка и проверка.
    const healthDays = !mgmt && y === 2026 ? Math.max(0, days.sick - sickEmpDays) + healthChildDays : 0;
    const selfMin = m < 8 ? 55066 : 62020;
    const healthLeaveBase = healthDays ? Math.round(selfMin * healthDays / wd) : 0;
    const healthLeaveContribution = Math.round(healthLeaveBase * rates.employer.zo);
    const pay = { ...pay0, tax: pay0.tax + taxAdj, net: pay0.net - taxAdj, erZo: pay0.erZo + healthLeaveContribution, erTotal: pay0.erTotal + healthLeaveContribution, cost: pay0.cost + healthLeaveContribution };
    const net = pay.net;
    return { ...pay, gross, net, payable: net - deductions - advance - inKind, id: e.id, name: e.name, contractType: (e.contract_type ?? "labour") as ContractType, rates, old, leaveAvg: Math.round(leaveAvg), leaveAdj, year: y, notTaxable, notInsurable, inKind, corrections, taxAdj,
      contract: e.gross, classPct, classYears, classAmt, bonus, deductions, advance,
      workdays: wd, worked, paidLeave: days.paid, unpaid: days.unpaid, sick: days.sick, sickEmployer, sickNoi: Math.max(0, days.sick - sickEmpDays), note: notes.join(", ") || "пълен месец",
      otherPaid: days.other_paid, child: days.child, unpaidStaj, modFloor: modApplied ? modFloor : 0, warn: warns.join(". ") || undefined, telkRelief, healthLeaveBase, healthLeaveContribution,
      cost: pay.cost };
  });
}
