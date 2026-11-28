"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "./access";
import { audit, db } from "./db";
import { saveLetterhead } from "./letterhead";
import { DEFAULT_LETTERHEAD, validColor, type Letterhead, type LetterheadStyle } from "./letterhead-types";

const MAX_IMG = 1_500_000; // знака data URL (картинките се смаляват в браузъра преди изпращане)

function img(fd: FormData, k: string) {
  const s = String(fd.get(k) ?? "");
  if (!s) return "";
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("Картинката трябва да е PNG или JPG.");
  if (s.length > MAX_IMG) throw new Error("Картинката е твърде голяма. Изберете по-малка (до 1 MB).");
  return s;
}

/** Запазва бланката от /settings/letterhead. */
export async function saveLetterheadAction(fd: FormData) {
  await requireRole("accountant");
  const on = (k: string) => fd.get(k) === "on" || fd.get(k) === "1";
  const t = (k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
  const style = (["classic", "center", "band"].includes(String(fd.get("style"))) ? fd.get("style") : "classic") as LetterheadStyle;
  let lh: Letterhead;
  try {
    lh = {
      ...DEFAULT_LETTERHEAD,
      enabled: on("enabled"), style, color: validColor(t("color", 7)),
      logo: img(fd, "logo"), stamp: img(fd, "stamp"), signature: img(fd, "signature"),
      web: t("web", 80), slogan: t("slogan", 120), footer: t("footer", 160),
      show: { eik: on("s_eik"), vat: on("s_vat"), address: on("s_address"), phone: on("s_phone"), email: on("s_email"), web: on("s_web"), iban: on("s_iban"), pages: on("s_pages") },
      stampOn: on("stampOn"),
    };
  } catch (e) {
    redirect(`/settings/letterhead?err=${encodeURIComponent((e as Error).message)}`);
  }
  await saveLetterhead(lh);
  await audit(await db(), "update", "letterhead", "1", { enabled: lh.enabled, style: lh.style, logo: !!lh.logo, stamp: !!lh.stamp, signature: !!lh.signature });
  revalidatePath("/", "layout");
  redirect("/settings/letterhead?saved=1");
}
