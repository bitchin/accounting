/** ЕТЗ за сключване на трудов договор; XSD проверката не замества проверката на НАП. */
export type EtzInput = { eik: string; egn: string; first: string; middle: string; last: string; contractDate: string; contractType: string; startDate: string; salary: number; nkpd: string; kid: string; ekatte: string; hoursCode: string; hours: number; leave: number };

export function buildEtz(v: EtzInput): string {
  const date = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  if (!/^\d{9}(\d{4})?$/.test(v.eik) || !/^\d{10}$/.test(v.egn)) throw new Error("Проверете ЕИК и ЕГН.");
  if (!v.first.trim() || !v.last.trim() || [v.first, v.middle, v.last].some((s) => s.length > 200 || /[\u0000-\u001f]/.test(s))) throw new Error("Попълнете име и фамилия.");
  if (!date(v.contractDate) || !date(v.startDate) || v.contractDate > v.startDate) throw new Error("Проверете датата на договора и датата на започване.");
  if (!/^\d{3}$/.test(v.contractType) || !/^\d{8}$/.test(v.nkpd) || !/^\d{4}$/.test(v.kid) || !/^\d{5}$/.test(v.ekatte)) throw new Error("Попълнете кодовете на основанието, НКПД, КИД и ЕКАТТЕ в изисквания формат.");
  if (!/^\d+$/.test(v.hoursCode) || Number(v.hoursCode) < 1 || !Number.isInteger(v.hours) || v.hours < 1 || !Number.isInteger(v.leave) || v.leave < 1 || !Number.isSafeInteger(v.salary) || v.salary <= 0) throw new Error("Проверете заплатата, работното време и отпуска.");
  const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tag = (k: string, s: string | number) => `      <${k}>${x(String(s))}</${k}>`;
  return ["<?xml version=\"1.0\" encoding=\"UTF-8\"?>", "<etzemploy>", `  <eik>${v.eik}</eik>`, "  <contract>", "    <rowenum>",
    tag("employtype", "01"), tag("codecorrection", 0), tag("documenttype", 1), tag("egn", v.egn), tag("egntype", 0), tag("firstname", v.first.trim()),
    ...(v.middle.trim() ? [tag("secondname", v.middle.trim())] : []), tag("thirdname", v.last.trim()), tag("contractdate", v.contractDate), tag("contracttype", v.contractType),
    tag("begindate", v.startDate), tag("salary", (v.salary / 100).toFixed(2)), tag("codenkpd", v.nkpd), tag("codekid", v.kid), tag("codeekatte", v.ekatte),
    tag("codehours", v.hoursCode), tag("workinghours", v.hours), tag("vacationdays", v.leave), "    </rowenum>", "  </contract>", "</etzemploy>", ""].join("\n");
}
