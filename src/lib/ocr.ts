import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { aiConfig, keyFor } from "./ai/config";
import { openaiChat, OpenAiError } from "./ai/openai";

const Groups = z.object({ a: z.number(), b: z.number(), v: z.number(), g: z.number() }).describe("суми по данъчни групи А, Б, В, Г, с точка за десетичен знак; 0 ако групата липсва");
const FiscalSchema = z.object({
  device: z.string().describe("индивидуален номер на фискалното устройство (ФУ), напр. BN025136, или празно"),
  fm: z.string().describe("номер на фискалната памет (ФП), обикновено 8 цифри до номера на ФУ, или празно"),
  date_from: z.string().describe("начало на периода на отчета, YYYY-MM-DD. Ако заглавието липсва (отрязано), датата на първия видим дневен отчет (блок)"),
  date_to: z.string().describe("край на периода на отчета, YYYY-MM-DD; ако липсва, датата на последния видим дневен отчет"),
  first_block: z.string().describe("номер на първия видим дневен отчет (Блок), напр. 0378"),
  last_block: z.string().describe("номер на последния дневен отчет (Блок)"),
  turnover: Groups.describe("СУМА ОБОРОТ по групи (Оборот*А, *Б, *В, *Г), с ДДС"),
  vat: Groups.describe("ДДС по групи (ДДС*А … ДДС*Г)"),
  storno_turnover: Groups.describe("СУМА СТОРНО ОБОРОТ по групи"),
  storno_vat: Groups.describe("сторно ДДС по групи"),
  card: z.number().describe("платено с карта (дебитна/кредитна) за периода, ако е отпечатано; иначе 0"),
});
export type ScannedFiscal = z.infer<typeof FiscalSchema>;

const InvoiceSchema = z.object({
  doc_kind: z.enum(["invoice", "fiscal_report", "other"]).describe("invoice: фактура или известие; fiscal_report: отчет от касов апарат (дневен Z-отчет или периодичен отчет на фискално устройство, с Оборот*А/Б и ДДС по групи); other: нещо друго"),
  fiscal: FiscalSchema.describe("само при fiscal_report; иначе празни текстове и нули"),
  doc_type: z.enum(["invoice", "credit", "debit"]).describe("invoice: фактура; credit: кредитно известие (намалява сума по фактура, често с минус); debit: дебитно известие"),
  ref_number: z.string().describe("при кредитно/дебитно известие: номер на фактурата, към която е издадено; иначе празно"),
  is_invoice: z.boolean().describe("true, ако документът е фактура или кредитно/дебитно известие"),
  direction: z.enum(["purchase", "sale"]).describe("purchase: нашата фирма е получател (купувач); sale: нашата фирма е доставчик (продавач)"),
  counterparty_name: z.string().describe("името на другата фирма (не нашата)"),
  counterparty_eik: z.string().describe("ЕИК/БУЛСТАТ на другата фирма, само цифри, или празно"),
  counterparty_vat: z.string().describe("ДДС номер на другата фирма, напр. BG123456789, или празно"),
  counterparty_country: z.string().describe("двубуквен код на държавата на другата фирма, напр. BG, DE"),
  number: z.string().describe("номер на фактурата точно както е отпечатан"),
  date: z.string().describe("дата на издаване, YYYY-MM-DD"),
  due: z.string().describe("падеж/срок за плащане, YYYY-MM-DD, или празно ако няма"),
  payment_method: z.enum(["bank", "cash", "card", "unknown"]).describe("начин на плащане, както е посочен на документа: bank (банков превод), cash (в брой), card (с карта), unknown (не е посочен)"),
  description: z.string().describe("кратко описание на български какво е купено/продадено, до 60 знака"),
  category: z.enum(["materials", "fuel", "rent", "utilities", "services", "other"]).describe("вид разход: materials (материали, суровини, стоки), fuel (гориво, транспорт), rent (наем), utilities (ток, вода, интернет, телефон), services (счетоводство, реклама, ремонт, други услуги), other"),
  currency: z.string().describe("трибуквен код ISO 4217 на валутата, в която е фактурата: EUR, BGN, USD, GBP и т.н."),
  net: z.number().describe("данъчна основа (сума без ДДС) във валутата на фактурата"),
  vat: z.number().describe("начислен ДДС във валутата на фактурата"),
  vat_rate: z.number().describe("ставка на ДДС в проценти: 20, 9 или 0"),
  total: z.number().describe("сума за плащане във валутата на фактурата"),
  continuation: z.boolean().describe("true само ако документът е страница от многостраничен PDF и е продължение на фактура от предишната страница (няма собствено заглавие „Фактура“ с номер и дата в началото, а продължава редовете или итоговете). За първа или единствена страница на фактура: false"),
  notes: z.string().describe("до 2 кратки изречения на прост български: какво човек трябва да провери (напр. „Сумата не се чете.“). Без имена на полета и технически думи; празно, ако всичко е ясно. Фактура в евро е нормална и не се коментира"),
});
export type ScannedInvoice = z.infer<typeof InvoiceSchema>;

const prompt = (company: { name: string; eik: string }) => `Ти разчиташ фактури за малка българска фирма: ${company.name}, ЕИК ${company.eik}.
Извлечи данните от приложения документ. Сумите са числа с точка за десетичен знак, без валута.
От 01.01.2026 г. България е в еврозоната: официалната валута и основната валута на счетоводството е еврото (EUR). Фактура в евро е напълно нормална, не я отбелязвай като необичайна.
Левът (BGN) вече е чужда валута с фиксиран курс 1,95583 лв. за 1 €; среща се в стари фактури (преди 2026 г.) и като допълнителна информация.
Ако на фактурата сумите са посочени и в евро, и в левове, валутата е EUR и взимаш сумите в евро. Ако са само в левове, валутата е BGN.
Ако фактурата е издадена от ${company.name}, това е продажба (sale); иначе е покупка (purchase).
Внимание: платформи за доставка и големи доставчици (напр. Glovo, Wolt, foodpanda, мобилни оператори) често слагат данните на клиента (${company.name}) най-отгоре, а своите (име, ДДС номер, адрес, IBAN) в долния колонтитул. Тогава издател е другата фирма и документът е покупка (purchase); контрагент е фирмата от колонтитула. Издателят е фирмата, чиято е номерацията и чийто ДДС номер е посочен като на доставчик.
При кредитно или дебитно известие is_invoice=true, а сумите net, vat и total се дават като положителни числа (без минус), дори в документа да са с минус.
Ако документът е отчет от касов апарат (фискално устройство), doc_kind=fiscal_report, is_invoice=false и попълни само fiscal; полетата за фактура остави празни или 0.
Ако поле липсва или не се чете, остави празен текст или 0 и го спомени в notes. Не измисляй стойности.`;

export class OcrError extends Error {
  constructor(public code: "nokey" | "notinvoice" | "refused" | "failed", message: string, cause?: unknown) { super(message, cause === undefined ? undefined : { cause }); }
}

/** Наистина ли е прекъсната връзка, или отговорът е дошъл, но не е бил какъвто трябва. */
function lost(e: unknown, who: string): OcrError {
  const m = e instanceof Error ? `${e.name}: ${e.message} ${(e as { cause?: { code?: string } }).cause?.code ?? ""}` : String(e);
  const net = /fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket|network|Connection|abort|timeout/i.test(m);
  return new OcrError("failed", net ? `Няма връзка с ${who}. Опитайте пак.` : `${who} върна отговор, който не успях да разчета. Опитайте пак.`, e);
}

export type Part = { page: number; pages: number };
/** Допълнителни изображения към документа: увеличени горна и долна половина на страницата. */
export type Extra = { bytes: Buffer; mime: string };
const extraNote = "Приложени са и увеличени изрязани части от страницата (горна и долна половина), за да се четат по-добре ситните цифри: номер, дата, ЕИК и сумите. Използвай ги за точните стойности.";
const ask = (part?: Part) => part && part.pages > 1
  ? `Това е страница ${part.page} от ${part.pages} от PDF файл, в който може да има няколко фактури. Разчети фактурата на тази страница. Ако страницата само продължава фактура от предишната страница, отбележи continuation=true и попълни каквото се вижда. Ако на страницата няма фактура (празна, общи условия, опис), is_invoice=false.`
  : "Разчети тази фактура.";

export async function readInvoice(bytes: Buffer, mime: string, company: { name: string; eik: string }, part?: Part, extras: Extra[] = []): Promise<ScannedInvoice> {
  const cfg = aiConfig();
  const key = keyFor(cfg, cfg.ocr);
  if (!key) throw new OcrError("nokey", cfg.ocr === "openai" ? "Липсва ключ за OpenAI (Данни за фирмата → Изкуствен интелект)." : "Липсва ключ за Claude (Данни за фирмата → Изкуствен интелект).");
  const text = ask(part) + (extras.length ? `\n${extraNote}` : "");
  const run = (careful: boolean) => cfg.ocr === "openai" ? readOpenAi(key, cfg.openaiModel, bytes, mime, company, text, extras) : readClaude(key, cfg.anthropicModel, bytes, mime, company, text, extras, careful);
  let out = await run(false);
  // бързото четене не е хванало основното (номер, дата или сума): още един опит, по-внимателен
  if (out.doc_kind === "invoice" && out.is_invoice && !out.continuation && (!out.number || !/^\d{4}-\d{2}-\d{2}$/.test(out.date) || !(out.total > 0))) {
    try { const again = await run(true); if (again.total > 0 || (again.number && !out.number)) out = again; } catch { /* оставяме първия резултат */ }
  }
  if (out.doc_kind === "fiscal_report") return out;
  if (!out.is_invoice && !out.continuation) throw new OcrError("notinvoice", part && part.pages > 1 ? "На тази страница няма фактура." : "Това не прилича на фактура.");
  return out;
}

async function readClaude(apiKey: string, model: string, bytes: Buffer, mime: string, company: { name: string; eik: string }, text: string, extras: Extra[], careful: boolean): Promise<ScannedInvoice> {
  const client = new Anthropic({ apiKey });
  const data = bytes.toString("base64");
  const file: Anthropic.Beta.BetaContentBlockParam = mime === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
    : { type: "image", source: { type: "base64", media_type: mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data } };
  let res;
  try {
    res = await client.beta.messages.parse({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: careful ? "high" : "low", format: betaZodOutputFormat(InvoiceSchema) },
      system: prompt(company),
      messages: [{ role: "user", content: [file, ...extras.map((x): Anthropic.Beta.BetaContentBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: x.bytes.toString("base64") } })), { type: "text", text }] }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new OcrError("nokey", "Ключът за Claude не е валиден.");
    if (e instanceof Anthropic.RateLimitError) throw new OcrError("failed", "Твърде много заявки. Опитайте пак след минута.");
    if (e instanceof Anthropic.APIError) throw new OcrError("failed", `Claude върна грешка (${e.status}). Опитайте пак.`);
    throw lost(e, "Claude");
  }
  if (res.stop_reason === "refusal") throw new OcrError("refused", "Документът не можа да бъде обработен.");
  const out = res.parsed_output;
  if (!out) throw new OcrError("failed", "Не успях да разчета документа. Опитайте с по-ясна снимка.");
  return out;
}

async function readOpenAi(key: string, model: string, bytes: Buffer, mime: string, company: { name: string; eik: string }, text: string, extras: Extra[]): Promise<ScannedInvoice> {
  const data = `data:${mime};base64,${bytes.toString("base64")}`;
  const part = mime === "application/pdf" ? { type: "file", file: { filename: "faktura.pdf", file_data: data } } : { type: "image_url", image_url: { url: data, detail: "high" } };
  const schema = z.toJSONSchema(InvoiceSchema) as Record<string, unknown>;
  delete schema.$schema;
  let c;
  try {
    c = await openaiChat(key, {
      model,
      messages: [{ role: "system", content: prompt(company) }, { role: "user", content: [part, ...extras.map((x) => ({ type: "image_url", image_url: { url: `data:${x.mime};base64,${x.bytes.toString("base64")}`, detail: "high" } })), { type: "text", text }] }],
      response_format: { type: "json_schema", json_schema: { name: "invoice", strict: true, schema } },
    });
  } catch (e) {
    if (e instanceof OpenAiError) throw new OcrError(e.status === 401 ? "nokey" : "failed", e.status === 401 ? "Ключът за OpenAI не е валиден." : e.status === 429 ? "Твърде много заявки или няма кредит в OpenAI. Опитайте пак след минута." : e.message);
    throw lost(e, "OpenAI");
  }
  if (c.message.refusal) throw new OcrError("refused", "Документът не можа да бъде обработен.");
  const parsed = InvoiceSchema.safeParse((() => { try { return JSON.parse(c.message.content ?? ""); } catch { return null; } })());
  if (!parsed.success) throw new OcrError("failed", "Не успях да разчета документа. Опитайте с по-ясна снимка.");
  return parsed.data;
}
