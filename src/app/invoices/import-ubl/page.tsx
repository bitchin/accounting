import { redirect } from "next/navigation";

/** Старият адрес за качване на XML: вече е в „Е-фактури“. */
export default function ImportUbl() {
  redirect("/einvoices?tab=in");
}
