import { requireRole } from "@/lib/access";
import { audit, db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Всички лични данни за един служител (право на достъп по чл. 15 GDPR). */
export async function GET(req: Request) {
  await requireRole("accountant");
  const id = Number(new URL(req.url).searchParams.get("employee"));
  const pg = await db();
  const q = async (sql: string) => { try { return (await pg.query(sql, [id])).rows; } catch { return []; } };
  const emp = (await q("select * from employees where id=$1"))[0];
  if (!emp) return new Response("Няма такъв служител", { status: 404 });
  const data = {
    exported_at: new Date().toISOString(),
    employee: emp,
    leaves: await q("select * from leaves where employee_id=$1"),
    pay_items: await q("select * from pay_items where employee_id=$1"),
    timesheet: await q("select * from timesheet where employee_id=$1"),
    documents: await q("select id, name, created_at, body from generated_docs where employee_id=$1"),
    payslips_sent: await q("select * from payslip_sent where employee_id=$1"),
  };
  await audit(pg, "export_personal", "employee", id);
  return new Response(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="lichni-danni-${id}.json"` } });
}
