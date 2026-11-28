import { NextResponse } from "next/server";
import { openApi } from "@/lib/api-spec";

export const dynamic = "force-static";

/** Описанието на API (OpenAPI 3.1) за генератори на клиенти и Postman. Без ключ. */
export function GET() {
  return NextResponse.json(openApi);
}
