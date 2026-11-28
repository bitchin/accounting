// Сума с думи на български (за касови ордери): „сто двадесет и три евро и 45 цента“.
const ones = ["", "един", "два", "три", "четири", "пет", "шест", "седем", "осем", "девет"];
const onesF = ["", "една", "две", "три", "четири", "пет", "шест", "седем", "осем", "девет"];
const teens = ["десет", "единадесет", "дванадесет", "тринадесет", "четиринадесет", "петнадесет", "шестнадесет", "седемнадесет", "осемнадесет", "деветнадесет"];
const tens = ["", "", "двадесет", "тридесет", "четиридесет", "петдесет", "шестдесет", "седемдесет", "осемдесет", "деветдесет"];
const hundreds = ["", "сто", "двеста", "триста", "четиристотин", "петстотин", "шестстотин", "седемстотин", "осемстотин", "деветстотин"];

const onesN = ["", "едно", "две", "три", "четири", "пет", "шест", "седем", "осем", "девет"];
type G = "m" | "f" | "n";
/** 0–999 като части (без „и“) в даден род: м. за милиони, ж. за хиляди, ср. за евро. */
function parts(n: number, g: G = "m"): string[] {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), o = n % 10;
  const out: string[] = [];
  if (h) out.push(hundreds[h]);
  if (t === 1) out.push(teens[o]);
  else { if (t) out.push(tens[t]); if (o) out.push((g === "f" ? onesF : g === "n" ? onesN : ones)[o]); }
  return out;
}
const join = (p: string[]) => (p.length > 1 ? p.slice(0, -1).join(" ") + " и " + p[p.length - 1] : p.join(""));

export function intWords(n: number, g: G = "n"): string {
  if (n === 0) return "нула";
  const mil = Math.floor(n / 1e6), th = Math.floor((n % 1e6) / 1000), rest = n % 1000;
  const groups: string[] = [];
  if (mil) groups.push(mil === 1 ? "един милион" : `${join(parts(mil))} милиона`);
  if (th) groups.push(th === 1 ? "хиляда" : `${join(parts(th, "f"))} хиляди`);
  if (rest) {
    const p = parts(rest, g);
    // „и“ пред последната група, ако тя е една дума: „хиляда и сто“
    groups.push(groups.length && p.length === 1 ? `и ${p[0]}` : join(p));
  }
  return groups.join(" ");
}

export function eurWords(cents: number): string {
  const e = Math.floor(Math.abs(cents) / 100), c = Math.abs(cents) % 100;
  return `${intWords(e)} евро и ${String(c).padStart(2, "0")} ${c === 1 ? "цент" : "цента"}`;
}
