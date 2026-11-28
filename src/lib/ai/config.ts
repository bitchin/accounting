import "server-only";
// Настройка на изкуствения интелект: кой доставчик чете фактурите и кой отговаря в асистента.
// Пази се за цялата инсталация в DATA_DIR/ai.json (само за собственика); ключовете от .env.local са резервни.
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../db";

export type Provider = "anthropic" | "openai";
export type AiConfig = { ocr: Provider; assistant: Provider; anthropicKey: string; openaiKey: string; anthropicModel: string; openaiModel: string };

export const DEFAULT_MODELS = { anthropic: "claude-opus-5-5", openai: "gpt-5" } as const;
const file = () => path.join(dataDir(), "ai.json");

export function readAiFile(): Partial<AiConfig> {
  try { return JSON.parse(fs.readFileSync(file(), "utf8")) as Partial<AiConfig>; } catch { return {}; }
}

export function aiConfig(): AiConfig {
  const f = readAiFile();
  const pick = (p: unknown): Provider => (p === "openai" ? "openai" : "anthropic");
  return {
    ocr: pick(f.ocr ?? process.env.AI_OCR_PROVIDER), assistant: pick(f.assistant ?? process.env.AI_ASSISTANT_PROVIDER),
    anthropicKey: f.anthropicKey || process.env.ANTHROPIC_API_KEY || "", openaiKey: f.openaiKey || process.env.OPENAI_API_KEY || "",
    anthropicModel: f.anthropicModel || process.env.ANTHROPIC_MODEL || DEFAULT_MODELS.anthropic, openaiModel: f.openaiModel || process.env.OPENAI_MODEL || DEFAULT_MODELS.openai,
  };
}

export function saveAiFile(c: Partial<AiConfig>) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ ...readAiFile(), ...c }, null, 2), { mode: 0o600 });
}

export const keyFor = (c: AiConfig, p: Provider) => (p === "openai" ? c.openaiKey : c.anthropicKey || process.env.ANTHROPIC_AUTH_TOKEN || "");
export const providerName = (p: Provider) => (p === "openai" ? "OpenAI" : "Claude (Anthropic)");
export const mask = (k: string) => (k ? `${k.slice(0, 7)}…${k.slice(-4)}` : "");
