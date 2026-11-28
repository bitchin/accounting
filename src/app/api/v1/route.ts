import { NextResponse } from "next/server";

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json({ name: "API за фактури", version: "1", docs: "/api/v1/openapi.json", endpoints: ["GET /api/v1/invoices", "POST /api/v1/invoices", "GET /api/v1/invoices/{id}", "GET /api/v1/invoices/{id}/ubl", "POST /api/v1/invoices/{id}/send", "POST /api/v1/invoices/{id}/annul"] });
}
