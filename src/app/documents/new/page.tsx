import { getCompany } from "@/lib/queries";
import TemplateEditor from "../TemplateEditor";

export const dynamic = "force-dynamic";

export default async function NewTemplate({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const [sp, company] = await Promise.all([searchParams, getCompany()]);
  return <TemplateEditor company={company} err={sp.err} />;
}
