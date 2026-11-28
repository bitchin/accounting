"use server";
import { requireRole } from "./access";
import { askAssistant, AssistantError, type ChatMsg } from "./assistant";
import { logError } from "./errlog";

export async function ask(history: ChatMsg[]): Promise<{ ok: true; answer: string } | { ok: false; error: string }> {
  await requireRole("viewer");
  const clean = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim() })) as ChatMsg[];
  if (!clean.length || clean[clean.length - 1].role !== "user") return { ok: false, error: "Напишете въпрос." };
  try {
    const r = await askAssistant(clean);
    return { ok: true, answer: r.answer };
  } catch (e) {
    if (e instanceof AssistantError) return { ok: false, error: e.message };
    logError("assistant", e);
    return { ok: false, error: "Нещо се обърка. Опитайте пак." };
  }
}
