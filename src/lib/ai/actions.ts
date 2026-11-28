"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Anthropic from "@anthropic-ai/sdk";
import { requireRole } from "../access";
import { aiConfig, keyFor, providerName, saveAiFile, type Provider } from "./config";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const prov = (v: string): Provider => (v === "openai" ? "openai" : "anthropic");
const go = (q: string): never => { revalidatePath("/settings"); redirect(`/settings?${q}#ai`); };

export async function saveAi(fd: FormData) {
  await requireRole("owner");
  const ak = str(fd.get("anthropicKey")), ok = str(fd.get("openaiKey"));
  saveAiFile({
    ocr: prov(str(fd.get("ocr"))), assistant: prov(str(fd.get("assistant"))),
    ...(ak ? { anthropicKey: ak } : {}), ...(ok ? { openaiKey: ok } : {}),
    ...(fd.get("clear_anthropic") === "on" ? { anthropicKey: "" } : {}), ...(fd.get("clear_openai") === "on" ? { openaiKey: "" } : {}),
    anthropicModel: str(fd.get("anthropicModel")), openaiModel: str(fd.get("openaiModel")),
  });
  go("saved=1");
}

/** Проверява ключа с безплатна заявка (списък с модели). */
export async function testAi(fd: FormData) {
  await requireRole("owner");
  const p = prov(str(fd.get("provider")));
  const cfg = aiConfig(), key = keyFor(cfg, p);
  if (!key) go(`err=${encodeURIComponent(`Няма ключ за ${providerName(p)}.`)}`);
  let msg = "";
  try {
    if (p === "openai") {
      const r = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) msg = r.status === 401 ? "Ключът за OpenAI не е валиден." : `OpenAI върна грешка (${r.status}).`;
    } else {
      await new Anthropic({ apiKey: key }).models.list({ limit: 1 });
    }
  } catch (e) {
    msg = e instanceof Anthropic.AuthenticationError ? "Ключът за Claude не е валиден." : `Няма връзка с ${providerName(p)}: ${e instanceof Error ? e.message.split("\n")[0] : e}`;
  }
  go(msg ? `err=${encodeURIComponent(msg)}` : `aiok=${p}`);
}
