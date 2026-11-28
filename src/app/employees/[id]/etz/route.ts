// Старата структура не съответства на XSD на НАП от 08.05.2026 г.
// Не създавайте данни като дата на договора или основание по предположение.
export const dynamic = "force-dynamic";

export async function GET() {
  return new Response("Генерирането на ЕТЗ е временно недостъпно: предишният формат не съответства на официалната схема на НАП. Използвайте програмата или портала на НАП.", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
