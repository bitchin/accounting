import { letterheadView } from "@/lib/letterhead";
import { LetterheadHeader, LetterheadPageStyle, SignStamp } from "./LetterheadView";

/** Бланката на фирмата най-горе в документа. Нищо не рисува, ако бланката е изключена в Настройки. */
export default async function Letterhead() {
  const v = await letterheadView().catch(() => null);
  if (!v?.enabled) return null;
  return <><LetterheadPageStyle v={v} /><LetterheadHeader v={v} /></>;
}

/** Подпис и печат на фирмата над реда за подпис. */
export async function CompanySign({ className }: { className?: string }) {
  const v = await letterheadView().catch(() => null);
  return v ? <SignStamp v={v} className={className} /> : null;
}
