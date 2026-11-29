import Link from "next/link";
import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";
import { notices } from "@/lib/tasks";
import ErrorReporter from "@/components/ErrorReporter";
import PwaRegister from "@/components/PwaRegister";
import { getCompany } from "@/lib/queries";
import { deniedIn, getUser } from "@/lib/auth";
import { deniedModule, moduleLabel } from "@/lib/modules";
import { headers } from "next/headers";
import { activeCompanyId, allowedCompanies, db } from "@/lib/db";
import { autoBackup } from "@/lib/backup";
import { isAccountantMode } from "@/lib/access";

// Montserrat с кирилица; next/font го сваля при build и го сервира от самата програма (и PDF-ите от сървъра го ползват)
const font = Montserrat({ subsets: ["latin", "cyrillic"], variable: "--font-main", display: "swap" });

export const metadata: Metadata = { title: "Счетоводство", description: "Счетоводство и заплати без счетоводни познания", manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" }, appleWebApp: { capable: true, title: "Счетоводство", statusBarStyle: "default" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };
// Всички страници четат базата при всяка заявка; нищо не се генерира предварително при build,
// за да не се отваря базата докато друг процес (пуснатата програма) я държи.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  // без вход (страниците /login и /setup): без меню и без данни на фирма
  if (!user) return <Html><main className="px-4">{children}</main></Html>;
  if (!(await allowedCompanies()).length) return (
    <Html><main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">Нямате достъп до фирма</h1>
      <p className="mt-2 text-sm text-slate-600">Влезли сте като {user.name}, но още нямате роля в нито една фирма. Помолете собственика да ви даде достъп от „Потребители“.</p>
      <a href="/logout" className="mt-6 inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold ring-1 ring-slate-200">Изход</a>
    </main></Html>
  );
  const c = await getCompany();
  autoBackup(await activeCompanyId()); // дневен архив, без да чакаме
  // известията за камбанката: при грешка просто без тях
  const bell = await db().then((pg) => notices(pg)).then((l) => l.map(({ key, title, detail, due, href, level }) => ({ key, title, detail, due, href, level }))).catch(() => []);
  const deny = deniedIn(user, await activeCompanyId());
  const mode = { acc: await isAccountantMode().catch(() => true), vat: c.vat_registered, deny };
  // раздел, до който собственикът не е дал достъп: вместо страницата се показва обяснение
  const blocked = deny.length ? deniedModule((await headers()).get("x-pathname") ?? "", deny) : null;
  return <Html><AppShell company={{ name: c.name, eik: c.eik }} user={{ name: user.name, username: user.username }} bell={bell} mode={mode}>{blocked ? (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-xl font-semibold">Нямате достъп до този раздел</h1>
      <p className="mt-2 text-sm text-slate-600">Разделът „{moduleLabel(blocked)}“ не е отворен за вашия потребител. Ако ви трябва, помолете собственика да го даде от „Потребители“.</p>
      <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold ring-1 ring-slate-200">Към началото</Link>
    </div>
  ) : children}</AppShell></Html>;
}

function Html({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bg">
      <body className={`${font.variable} antialiased`}><ErrorReporter /><PwaRegister />{children}</body>
    </html>
  );
}
