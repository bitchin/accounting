import { notFound } from "next/navigation";
import { getTemplate } from "@/lib/templates-db";
import { getCompany, listEmployees, NOW } from "@/lib/queries";
import FillClient from "./FillClient";

export const dynamic = "force-dynamic";

export default async function Fill({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ employee?: string; saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const t = await getTemplate(Number(id));
  if (!t) notFound();
  const [company, emps] = await Promise.all([getCompany(), listEmployees()]);
  const employees = emps.map((e) => ({ id: e.id, name: e.name, egn: e.egn, role: e.role, gross: e.gross, start_date: e.start_date, end_date: e.end_date ?? null }));
  return <FillClient template={{ id: t.id, name: t.name, body: t.body }} company={company} employees={employees} today={NOW.date} preselect={sp.employee} saved={!!sp.saved} />;
}
