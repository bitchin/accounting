"use client";
import ReasonForm from "./ReasonForm";

/** Анулиране на издаден документ с причина. */
export default function AnnulForm({ action, id, open, docName }: { action: (fd: FormData) => Promise<void>; id: number; open?: boolean; docName: string }) {
  return (
    <ReasonForm id="annul" action={action} fields={{ id }} open={open} label="Анулирай" confirm="Да, анулирай"
      title={`Анулиране на ${docName.toLowerCase()}`} placeholder="напр. грешен получател, сгрешена сума"
      text="Номерът остава зает, за да няма пропуски в поредицата. Документът излиза от счетоводството и от дневника за продажбите. Ако вече сте го изпратили на клиента, уведомете го и унищожете неговото копие." />
  );
}
