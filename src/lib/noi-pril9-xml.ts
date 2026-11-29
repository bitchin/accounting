// Приложение № 9 (удостоверение към болничен лист) като XML по официалната схема Pril9.xsd на НОИ (корен BPril9).
// Чиста функция без достъп до базата, за да се проверява с тест. Редът на елементите е редът в xsd:sequence.

export const NOI_TP: Record<number, string> = {
  1: "Благоевград", 2: "Бургас", 3: "Варна", 4: "Велико Търново", 5: "Видин", 6: "Враца", 7: "Габрово", 8: "Добрич", 9: "Кърджали", 10: "Кюстендил",
  11: "Ловеч", 12: "Монтана", 13: "Пазарджик", 14: "Перник", 15: "Плевен", 16: "Пловдив", 17: "Разград", 18: "Русе", 19: "Силистра", 20: "Сливен",
  21: "Смолян", 22: "София-град", 23: "София-област", 24: "Стара Загора", 25: "Търговище", 26: "Хасково", 27: "Шумен", 28: "Ямбол",
};

export type Pril9Month = { year: number; month: number; fromDay: number; toDay: number; days: number };
export type Pril9Doc = {
  sheetNo: string; issuedOn: string | null; inboundNo: string; inboundOn: string | null; from: string; to: string; egn: string; idType: 0 | 2; name: string;
  months: Pril9Month[]; dayHours: number; seniorityMonths: number; iban: string;
};
export type Pril9Input = {
  eik: string; companyName: string; tp: number; region: string; subRegion: string; city: string; postcode: string; address: string; phone: string; email: string;
  repName: string; repPosition: string; source: string; now: Date; docs: Pril9Doc[];
};

const x = (s: string | number) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const el = (n: string, v: string | number = "") => `<${n}>${x(v)}</${n}>`;
const date = (iso: string | null | undefined) => {
  if (!iso) return ["Day", "Month", "Year"].map((n) => el(n)).join("");
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return el("Day", d) + el("Month", m) + el("Year", y);
};
const dt = (n: string, iso: string | null | undefined) => `<${n}>${date(iso)}</${n}>`;
const emptyMonth = (withHours: boolean) => `<Months>${el("SickNumber")}${el("Month")}${el("Year")}${el("FromDay")}${el("ToDay")}${el("Days")}${withHours ? el("Hours") : ""}</Months>`;
const pad = (n: number) => String(n).padStart(2, "0");

/** Име → собствено, презиме, фамилия (последната дума е фамилията, средните са презиме). */
export function splitName(full: string): { first: string; sur: string; family: string } {
  const p = full.trim().split(/\s+/).filter(Boolean);
  if (p.length <= 1) return { first: "", sur: "", family: p[0] ?? "" };
  if (p.length === 2) return { first: p[0], sur: "", family: p[1] };
  return { first: p[0], sur: p.slice(1, -1).join(" "), family: p[p.length - 1] };
}

function bank(prefix: "" | "_Changed", iban: string) {
  return el(prefix ? "IBAN_Changed" : "IBAN", iban) +
    `<otherBankData${prefix}>${el("IBAN")}${el("BIC")}${el("BankName")}${el("BankCountryCode", 0)}${el("DocName")}${el("DocData")}</otherBankData${prefix}>`;
}

function doc(i: Pril9Input, d: Pril9Doc, n: number) {
  const nm = splitName(d.name), now = i.now;
  const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const rep = splitName(i.repName);
  const noSix = d.seniorityMonths < 6;
  const months = d.months.map((m, k) => `<BSickLeave>${el("SickNumber", k + 1)}${el("Month", m.month)}${el("Year", m.year)}${el("FromDay", m.fromDay)}${el("ToDay", m.toDay)}${el("Days", m.days)}${el("Hours")}${el("PersonalLegalWorkHours", Math.min(8, Math.max(1, d.dayHours)))}</BSickLeave>`).join("");
  const hasIban = !!d.iban;
  return `<NumberPril9>${el("Number", n)}${el("CodeOperation", 0)}${el("PatientsChartNumber", d.sheetNo)}${dt("DateIssued", d.issuedOn ?? d.from)}${dt("SickLeaveStartDate", d.from)}${dt("SickLeaveEndDate", d.to)}` +
    `<Insured>${el("FirstName", nm.first)}${el("SurName", nm.sur)}${el("FamilyName", nm.family)}${el("EGN", d.egn)}${el("FlagEGN", d.idType)}` +
    `<InsuredAddress>${el("EGNRegion", i.region)}${el("EGNSubRegion", i.subRegion)}${el("EGNCity", i.city)}${el("EGNPostalCode", i.postcode)}${el("EGNAddress", i.address)}${el("EGNPhone")}${el("EGNCellPhoneNumber")}${el("EGNEMail")}</InsuredAddress></Insured>` +
    el("FlagCertificate", 1) +
    `<Certificates>${el("RiskInsured", 1)}${el("EmploymentType", 0)}${dt("EploymentDateExpire", null)}${el("SelfEmploymentType", 9)}${dt("SelfEmploymentDateExpire", null)}` +
    `${el("SixMonthsInsurance", noSix ? 0 : 1)}${dt("DateOfAchievingInsuranceRigths", null)}${el("InsuranceRigthsOZM", 9)}${dt("DateOfAchievingInsuranceRigthsOZM", null)}` +
    `${el("TypeOfInsured", "01")}${el("EGNBulCountTOI", 1)}${el("DocNumber", 1)}${dt("InsuranceTerminationDate", null)}${dt("InsuranceStopDate", null)}` +
    `<SickLeaveMonths>${months}</SickLeaveMonths>` +
    `${el("FlagJobTransfer", 0)}<JobTransfer>${dt("DateOfJobTransfer", null)}${dt("DateOfJobTransferEnd", null)}${el("OrderNumberOfJobTransfer")}${dt("DateOfJobTransfer2", null)}${el("Salary_Begin", 0)}${el("SalaryMeasureForJobTransfered", 9)}${el("SalaryForJobTransfered")}${el("Salary_End", 0)}${el("SalaryMeasureForJobTransferedEnd", 9)}${el("SalaryForJobTransferedEnd")}</JobTransfer>` +
    `${el("Anketa", 0)}<AnketaSickLeave>${emptyMonth(true)}</AnketaSickLeave>${el("OrderNumberAnketa")}${dt("DateAnketa", null)}${el("AnketaCode")}` +
    `${el("LeaveWithPay", 0)}<LeaveWithPaySickLeave>${emptyMonth(false)}</LeaveWithPaySickLeave>${el("OrderLeaveWithPay")}${dt("DateOrderLeaveWithPay", null)}` +
    `${el("ChildDataFlag", 0)}<ChildData><BChildData/>${el("FlagTwins", 9)}${el("CountTwins")}${["ChildFlagAlive", "ChildFlagAdopted", "ChildFlagKindergarden", "ChildFlagMotherhood", "ChildFlagStepFamily", "FlagMissingParentsRights", "FlagRestrictedParentsRights", "FlagStepParent", "ChildFlagStepFamilyStopped"].map((f) => el(f, 0)).join("")}</ChildData>` +
    `${el("FlagOtherCircumstances", 0)}${el("OtherCircumstances")}${dt("DateOtherCircumstances", null)}${el("NumberInEmployerRegistry", d.inboundNo)}${dt("DateInEmployerRegistry", d.inboundOn)}` +
    `${el("BankAccountDeclared", hasIban ? 0 : 9)}${el("FlagBankAccount", hasIban ? 0 : 9)}${bank("", d.iban)}</Certificates>` +
    `<CertificateChanges>${el("InsuredIsDead", 0)}${dt("InsuredDateDead", null)}${dt("A2InsuranceTerminationDate", null)}${el("A2LeaveWithPay", 0)}<A2LeaveWithPaySickLeave>${emptyMonth(false)}</A2LeaveWithPaySickLeave>${el("A2OrderLeaveWithPay")}${dt("A2DateOrderLeaveWithPay", null)}` +
    `${el("ChildFlagAlive2", 0)}${dt("ChildDeathDate", null)}${dt("TerminationDateFromDeclaration", null)}${["A2ChildFlagAdopted", "A2ChildFlagKindergarden", "A2ChildFlagMotherhood", "A2ChildFlagStepFamily", "A2FlagMissingParentsRights", "A2FlagRestrictedParentsRights", "A2FlagStepParent", "A2ChildFlagStepFamilyStopped", "FamilyMemberIsDead"].map((f) => el(f, 0)).join("")}${dt("FamilyMemberDateDead", null)}` +
    `${el("A2FlagOtherCircumstances", 0)}${el("A2OtherCircumstances")}${dt("A2DateOtherCircumstances", null)}${el("A2NumberInEmployerRegistry")}${dt("A2DateInEmployerRegistry", null)}${el("BankAccountChanged", 0)}${el("FlagBankAccountChanged", 9)}${bank("_Changed", "")}</CertificateChanges>` +
    `<Representative>${el("FirstName", rep.first)}${el("SurName", rep.sur)}${el("FamilyName", rep.family)}${el("Position", i.repPosition)}${el("City", i.city)}</Representative>` +
    `${dt("DateCertificate", ymd)}${el("DateSaved", `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`)}${el("TimeSaved", `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`)}</NumberPril9>`;
}

export function pril9Xml(i: Pril9Input): string {
  const now = i.now, ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<BPril9>` +
    `${el("FlagDelegated", 0)}${el("TypeOfDocument", 0)}<NSSI_RO_All>${el("NSSI_RO", i.tp)}${el("NSSI_RO_Name", NOI_TP[i.tp] ?? "")}</NSSI_RO_All>` +
    `<Insurer>${el("FlagKasa", 0)}${el("BULSTATKasa", i.eik)}${el("BulName", i.companyName)}${el("BULSTAT")}` +
    `<BulAddressFull>${el("BulRegion", i.region)}${el("BulSubRegion", i.subRegion)}${el("BulCity", i.city)}${el("BulPostalCode", i.postcode)}${el("BulAddress", i.address)}${el("BulPhone", i.phone)}${el("BulCellPhoneNumber")}${el("BulEMail", i.email)}</BulAddressFull></Insurer>` +
    `<DocList>${i.docs.map((d, k) => doc(i, d, k + 1)).join("")}</DocList>` +
    `${el("Exported", 1)}${dt("DateExport", ymd)}${el("Source", i.source)}</BPril9>\n`;
}
