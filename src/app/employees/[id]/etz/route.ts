import { getCompany, getEmployee } from "@/lib/queries";
import { db } from "@/lib/db";
import { employeeNkpd, napCodes } from "@/lib/nap-codes";
import { download, ddmmyyyy } from "@/lib/nap-common";

export const dynamic = "force-dynamic";

// Електронен трудов запис (ЕТЗ), който от 01.06.2025 замества уведомлението по чл. 62, ал. 5 КТ.
// НЕПОТВЪРДЕНО: имената на елементите са от публичен парсер на подадени файлове [1]; официалните XSD
// (etz_employ_restrict.xsd) не са получени. Форматът на датите и кодовете contracttype/endreason са допускания.
// Файлът задължително се проверява с валидатора на НАП преди подаване.
const x = (s: string | number | null | undefined) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = await getEmployee(Number(id));
  if (!e) return new Response("Няма такъв служител", { status: 404 });
  const c = await getCompany();
  const pg = await db();
  const nc = { ...(await napCodes(pg)), nkpd: (await employeeNkpd(pg)).get(e.id) ?? "" };
  const end = new URL(req.url).searchParams.get("kind") === "end" && !!e.end_date;
  const [first, second = "", ...rest] = e.name.trim().split(/\s+/);
  const third = rest.length ? rest.join(" ") : second && !rest.length ? second : "";
  const names = rest.length ? [first, second, third] : [first, "", second];
  const d = (iso: string | null | undefined) => (iso ? ddmmyyyy(iso, ".") : "");
  const body = `<?xml version="1.0" encoding="windows-1251"?>
<!-- Проект на електронен трудов запис. ПРОВЕРЕТЕ С ВАЛИДАТОРА НА НАП преди подаване. Кодовете НКПД, КИД и ЕКАТТЕ са от Настройки и картона на служителя. -->
<etzemploy bulstat="${x(c.eik)}">
  <contract>
    <rowenum>1</rowenum>
    <documenttype>${end ? 3 : 1}</documenttype>
    <codecorrection>0</codecorrection>
    <egn>${x(e.egn)}</egn>
    <egntype>0</egntype>
    <firstname>${x(names[0])}</firstname>
    <secondname>${x(names[1])}</secondname>
    <thirdname>${x(names[2])}</thirdname>
    <contractdate>${d(addDays(e.start_date, -1))}</contractdate>
    <contracttype>1</contracttype>
    <begindate>${d(e.start_date)}</begindate>
    <termdate></termdate>
    <changedate></changedate>
    <entrydate>${d(e.start_date)}</entrydate>
    <salary>${(e.gross / 100).toFixed(2)}</salary>
    <codenkpd>${x(nc.nkpd)}</codenkpd>
    <codekid>${x(nc.kid)}</codekid>
    <codeekatte>${x(nc.ekatte)}</codeekatte>
    <codehours>1</codehours>
    <workinghours>${e.hours}</workinghours>
    <vacationdays>${e.leave_per_year}</vacationdays>
    <usedvacation>${end ? e.used : ""}</usedvacation>
    <enddate>${end ? d(e.end_date) : ""}</enddate>
    <endreason>${end ? x(e.end_reason) : ""}</endreason>
    <experience></experience>
    <noexperience></noexperience>
  </contract>
</etzemploy>
`;
  return download(body, `ETZ${c.eik}.XML`, "application/xml; charset=windows-1251");
}
