import "server-only";
import { db } from "./db";
import { getUser } from "./auth";

export type Step = { key: string; title: string; text: string; href: string; done: boolean; optional?: boolean };

/** Първите стъпки за нова фирма. Всяка се отмята сама, когато данните са въведени. */
export async function onboarding(): Promise<{ steps: Step[]; hidden: boolean } | null> {
  const pg = await db();
  await pg.query("alter table settings add column if not exists onboarding_hidden boolean not null default false");
  const s = (await pg.query<{ name: string; eik: string; address: string; manager: string; iban: string; vat_registered: boolean; vat_no: string; hidden: boolean }>(
    "select name, eik, address, manager, iban, vat_registered, vat_no, onboarding_hidden hidden from settings where id=1")).rows[0];
  if (!s) return null;
  const n = async (sql: string) => Number((await pg.query<{ n: number }>(sql)).rows[0]?.n ?? 0);
  const [parties, invoices, employees, opening] = await Promise.all([
    n("select count(*)::int n from parties"), n("select count(*)::int n from invoices"), n("select count(*)::int n from employees"),
    n("select count(*)::int n from journal where doc_type='opening'"),
  ]);
  const user = await getUser().catch(() => null);
  const steps: Step[] = [
    { key: "company", title: "Попълнете данните за фирмата", text: "Име, ЕИК, адрес и управител. Излизат на фактурите и в декларациите.", href: "/settings",
      done: !!(s.name && s.eik && s.address && s.manager && (!s.vat_registered || s.vat_no)) },
    { key: "iban", title: "Добавете банкова сметка", text: "IBAN-ът излиза на фактурите, за да ви плащат клиентите.", href: "/settings", done: !!s.iban },
    { key: "opening", title: "Начални салда, ако фирмата е работила и преди", text: "Колко пари има в банката и касата, кой ви дължи и на кого дължите към датата на започване. За нова фирма пропуснете.", href: "/ledger/opening", done: opening > 0, optional: true },
    { key: "party", title: "Добавете първия клиент или доставчик", text: "По ЕИК програмата проверява фирмата, а при ЕС фирма и ДДС номера във VIES.", href: "/parties/new", done: parties > 0 },
    { key: "invoice", title: "Издайте или качете първата фактура", text: "Издайте фактура на клиент или снимайте фактура от доставчик. Програмата я осчетоводява сама.", href: "/invoices/new", done: invoices > 0 },
    { key: "employees", title: "Въведете служителите, ако имате", text: "Трудов договор, заплата и отпуски. Програмата смята заплатите и подготвя декларациите.", href: "/employees/new", done: employees > 0, optional: true },
    { key: "2fa", title: "Пуснете вход с код от телефона", text: "Двуфакторният вход пази данните, дори ако някой научи паролата ви.", href: "/users#2fa", done: !!user?.has2fa, optional: !user },
    { key: "backup", title: "Проверете архива", text: "Програмата прави копие на данните всеки ден. Вижте дали е криптирано и къде се пази.", href: "/backup", done: !!process.env.BACKUP_KEY, optional: true },
  ];
  return { steps, hidden: s.hidden };
}
