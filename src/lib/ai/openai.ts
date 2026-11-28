import "server-only";
// OpenAI през REST (Chat Completions), без допълнителен пакет.

export class OpenAiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type Msg = Record<string, unknown>;
export async function openaiChat(key: string, body: { model: string; messages: Msg[]; tools?: unknown[]; response_format?: unknown; max_completion_tokens?: number }) {
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000),
    });
  } catch { throw new OpenAiError(0, "Няма връзка с OpenAI. Проверете интернета."); }
  const j = (await res.json().catch(() => ({}))) as { error?: { message?: string }; choices?: { finish_reason: string; message: { content: string | null; refusal?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] };
  if (!res.ok) throw new OpenAiError(res.status, j.error?.message ?? `OpenAI върна грешка (${res.status}).`);
  const c = j.choices?.[0];
  if (!c) throw new OpenAiError(500, "OpenAI не върна отговор.");
  return c;
}
