import { getCompany, listParties } from "@/lib/queries";
import ScanClient from "./ScanClient";

export const dynamic = "force-dynamic";

export default async function ScanPage() {
  return <ScanClient parties={await listParties()} vatRegistered={(await getCompany()).vat_registered} />;
}
