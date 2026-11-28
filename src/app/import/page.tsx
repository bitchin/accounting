import { Explain, PageHeader } from "@/components/ui";
import { NOW } from "@/lib/queries";
import ImportClient from "./ImportClient";

export const dynamic = "force-dynamic";

export default function ImportPage() {
  return (
    <>
      <PageHeader title="Прехвърляне от друга програма" subtitle="Microinvest, Ажур, Бизнес Навигатор, Excel: начални салда, контрагенти, фактури и стоки" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px] [&>*]:min-w-0">
        <ImportClient today={NOW.date} />
        <div className="space-y-4">
          <Explain title="Препоръчан ред">
            1. Клиенти и доставчици. 2. Начални салда към 1 януари (или към първия ден на месеца, от който започвате). 3. Стоки и материали с наличностите. 4. Фактурите от началото на периода, ако искате пълни дневници. Нищо не се записва преди да натиснете „Запиши“, а грешките се показват по редове.
          </Explain>
          <Explain title="Ако нещо не съвпада">
            Различните програми и версии изнасят колоните с различни имена. Изберете ръчно коя колона какво е. Ако салдата не балансират, обикновено липсва ред за печалбата (сметка 123) или за минали години (121/122).
          </Explain>
        </div>
      </div>
    </>
  );
}
