// Засичане на банкови редове с фактури: чисти функции (без база), за да се тестват отделно.

export type MLine = { date: string; direction: "in" | "out"; amount: number; counterparty: string; description: string };
export type MInvoice = { id: number; kind: "out" | "in"; number: string; party: string; date: string; left: number };
export type Alloc = { id: number; amount: number };
export type MResult =
  | { kind: "invoice"; alloc: Alloc[]; confidence: "high" | "mid" | "low"; reason: string; byNumber?: boolean }
  | { kind: "pos"; account: string; reason: string; deduct?: Alloc[] }
  | { kind: "none" };

const CYR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "i", ю: "yu", я: "ya",
};

/** Свежда кирилица и банковата латиница до един вид: „ALEKSAND'R KhRISTOV“ и „Александър Христов“ дават еднакви думи. */
export function canon(s: string): string {
  return s.toLowerCase()
    .replace(/[а-яѝ]/g, (c) => CYR[c] ?? c)
    .replace(/'/g, "a")          // банките пишат ъ като апостроф
    .replace(/kh/g, "h")
    .replace(/iy|yi|y/g, "i")
    .replace(/ii+/g, "i")
    .replace(/w/g, "v")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

const STOP = new Set(["eood", "ood", "ead", "ad", "et", "sd", "kd", "ltd", "llc", "gmbh", "bulgaria", "balgaria", "bg", "bgr", "sofia", "sofiia", "sofiya",
  "fee", "for", "payment", "transfer", "sepa", "instant", "transaction", "reversal", "of", "eur", "the", "and", "plovdiv", "varna", "burgas"]);

export function words(s: string, own: Set<string> = new Set()): string[] {
  return canon(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !own.has(w) && !/^\d+$/.test(w) && !/^[a-z]{2}\d{2}[a-z0-9]{8,}$/.test(w));
}

/** Плащане от картовия терминал (оборот от касовия апарат), такса по него или карта. */
export function posKind(l: MLine): "sale" | "fee" | null {
  const t = `${l.counterparty} ${l.description}`.toLowerCase();
  if (l.direction === "in" && /payment on tid|payment on mypos|плащане с карта на пос/.test(t)) return "sale";
  if (l.direction === "out" && /transaction fee|такса за трансакция/.test(t) && l.amount < 2000) return "fee";
  return null;
}

const PF_NAME: Record<string, string> = { glovo: "Glovo", bolt: "Bolt", volt: "Wolt", foodpanda: "foodpanda" };

/** Платформа за доставка, ако текстът е от нея (Bolt, Glovo, Wolt и др.). */
export function platformOf(text: string): string | null {
  const m = canon(text).match(/(^| )(glovo|bolt|volt|foodpanda)( |$)/);
  return m ? m[2] : null;
}

function hasNumber(text: string, number: string) {
  const short = number.replace(/^0+/, "");
  return [number, short].filter((v) => v.length >= 3).some((v) => new RegExp(`(^|\\D)${v}(\\D|$)`).test(text));
}

/** Подмножество фактури (до 14 най-стари) с точна сума; връща ги по дата. */
function exactSubset(list: MInvoice[], amount: number): MInvoice[] | null {
  const xs = list.slice(0, 14);
  let best: MInvoice[] | null = null;
  const go = (i: number, sum: number, pick: MInvoice[]) => {
    if (best) return;
    if (sum === amount && pick.length) { best = [...pick]; return; }
    if (i >= xs.length || sum > amount) return;
    pick.push(xs[i]); go(i + 1, sum + xs[i].left, pick); pick.pop();
    go(i + 1, sum, pick);
  };
  go(0, 0, []);
  return best;
}

/**
 * Засича редовете с фактурите. Остатъците по фактурите намаляват в хода на засичането, така че една фактура
 * не се плаща два пъти от едно извлечение. own: думи от името на нашата фирма (не се броят за съвпадение).
 */
export function matchLines(lines: MLine[], invoices: MInvoice[], own: Set<string> = new Set()): MResult[] {
  const left = new Map(invoices.map((i) => [i.id, i.left]));
  const iw = new Map(invoices.map((i) => [i.id, new Set(words(i.party, own))]));
  const open = (dir: "in" | "out") => invoices.filter((i) => (dir === "in" ? i.kind === "out" : i.kind === "in") && (left.get(i.id) ?? 0) > 0)
    .map((i) => ({ ...i, left: left.get(i.id)! })).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  const take = (alloc: Alloc[]) => { for (const a of alloc) left.set(a.id, (left.get(a.id) ?? 0) - a.amount); return alloc; };

  return lines.map((l): MResult => {
    const pk = posKind(l);
    if (pk === "sale") return { kind: "pos", account: "4981", reason: "Плащане с карта през терминала: оборотът е в отчета от касовия апарат." };
    if (pk === "fee") return { kind: "pos", account: "602", reason: "Такса на терминала за картово плащане." };
    const text = `${l.counterparty} ${l.description}`;
    const tw = new Set(words(text, own));
    const cands = open(l.direction);
    // 1) номер на фактура в основанието
    const byNum = cands.filter((i) => hasNumber(text, i.number));
    if (byNum.length) {
      const sum = byNum.reduce((s, i) => s + i.left, 0);
      if (sum === l.amount) return { kind: "invoice", alloc: take(byNum.map((i) => ({ id: i.id, amount: i.left }))), confidence: "high", byNumber: true, reason: byNum.length > 1 ? `Номерата на ${byNum.length} фактури са в основанието и сумата съвпада.` : "Номерът на фактурата е в основанието и сумата съвпада." };
      // част от фактурите в основанието: разпределяме по тях, най-старите първо
      const alloc: Alloc[] = []; let rest = l.amount;
      for (const i of byNum) { if (rest <= 0) break; const a = Math.min(i.left, rest); alloc.push({ id: i.id, amount: a }); rest -= a; }
      return { kind: "invoice", alloc: take(alloc), confidence: "mid", byNumber: true, reason: byNum.length > 1
        ? `В основанието има ${byNum.length} фактури, но сумата не съвпада точно${rest > 0 ? ` (остават ${(rest / 100).toFixed(2)} € без фактура: вероятно фактура, която още не е качена)` : ""}.`
        : rest > 0 ? `Номерът съвпада; плащането е с ${(rest / 100).toFixed(2)} € повече от фактурата (вероятно и за фактура, която още не е качена).` : "Номерът съвпада, но сумата е по-малка. Ще остане да се доплати." };
    }
    // 2) превод от платформа за доставка: закрива вземането от нея (4982), а фактурите ѝ с номер в основанието са удържани
    const pf = l.direction === "in" ? platformOf(text) : null;
    if (pf) {
      const theirs = invoices.filter((i) => i.kind === "in" && (left.get(i.id) ?? 0) > 0 && canon(i.party).split(" ").includes(pf) && hasNumber(text, i.number));
      const deduct = take(theirs.map((i) => ({ id: i.id, amount: left.get(i.id)! })));
      return { kind: "pos", account: "4982", deduct, reason: `Превод от ${PF_NAME[pf] ?? pf}: парите от поръчките са в отчета от касовия апарат.${deduct.length ? ` Фактурите им ${theirs.map((i) => i.number).join(", ")} са удържани от превода.` : ""}` };
    }
    // 3) фирмата: думите от името ѝ са в реда (латиница или кирилица)
    const named = cands.filter((i) => [...iw.get(i.id)!].some((w) => w.length >= 4 && tw.has(w)));
    if (named.length) {
      const one = named.find((i) => i.left === l.amount);
      if (one) return { kind: "invoice", alloc: take([{ id: one.id, amount: one.left }]), confidence: "high", reason: "Фирмата и сумата съвпадат." };
      // плащане за няколко фактури на същата фирма
      for (const pid of [...new Set(named.map((i) => i.party))]) {
        const own2 = named.filter((i) => i.party === pid);
        const sub = exactSubset(own2, l.amount);
        if (sub) return { kind: "invoice", alloc: take(sub.map((i) => ({ id: i.id, amount: i.left }))), confidence: "high", reason: `Фирмата съвпада, а сумата е точно колкото ${sub.length} нейни фактури (${sub.map((i) => i.number.replace(/^0+/, "")).join(", ")}).` };
      }
      // частично: най-старите фактури първо
      const firm = named.filter((i) => i.party === named[0].party);
      const alloc: Alloc[] = []; let rest = l.amount;
      for (const i of firm) { if (rest <= 0) break; const a = Math.min(i.left, rest); alloc.push({ id: i.id, amount: a }); rest -= a; }
      const covered = l.amount - rest;
      return { kind: "invoice", alloc: take(alloc), confidence: "low", reason: rest > 0
        ? `Фирмата съвпада, но сумата е повече от неплатените ѝ фактури с ${(rest / 100).toFixed(2)} €. Проверете.`
        : `Фирмата съвпада, сумата не отговаря точно. Разпределих ${(covered / 100).toFixed(2)} € по най-старите ${alloc.length} фактури. Проверете.` };
    }
    // 3) само сумата (без фирма): само ако е единствена и не е дребна
    const sameAmt = cands.filter((i) => i.left === l.amount);
    if (sameAmt.length === 1 && l.amount >= 5000) return { kind: "invoice", alloc: take([{ id: sameAmt[0].id, amount: l.amount }]), confidence: "mid", reason: "Само сумата съвпада. Проверете фирмата." };
    return { kind: "none" };
  });
}
