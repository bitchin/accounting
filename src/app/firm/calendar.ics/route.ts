import { allDeadlines, toIcs } from "@/lib/deadlines";
import { NOW } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const ics = toIcs(await allDeadlines(NOW.date));
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="srokove.ics"' } });
}
