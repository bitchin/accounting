// Грешка за потребителя (на български). В production Next.js скрива текста на грешките от сървъра,
// но запазва `digest`, затова пренасяме текста в него. app/error.tsx го разчита с userMessage().
const PREFIX = "UE:";
export function userError(message: string): Error {
  const e = new Error(message) as Error & { digest: string };
  e.digest = PREFIX + encodeURIComponent(message);
  return e;
}
export function userMessage(digest?: string): string | null {
  if (!digest?.startsWith(PREFIX)) return null;
  try { return decodeURIComponent(digest.slice(PREFIX.length)); } catch { return null; }
}
