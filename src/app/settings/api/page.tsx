import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft, Download } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import RowMenu, { type RowAction } from "@/components/RowMenu";
import { db } from "@/lib/db";
import { hasRole } from "@/lib/access";
import { listApiKeys } from "@/lib/api-keys";
import { deleteKeyAction, revokeKeyAction } from "@/lib/api-key-actions";
import NewKey from "./NewKey";

export const dynamic = "force-dynamic";

const Code = ({ children }: { children: string }) => <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{children}</pre>;

export default async function ApiSettings() {
  const [keys, owner, h] = await Promise.all([db().then(listApiKeys), hasRole("owner"), headers()]);
  const pending = owner ? (await (await db()).query<{ name: string; idem: string; created_at: string }>(
    "select k.name, i.idem, i.created_at::text from api_idem i join api_keys k on k.id=i.key_id where i.status=0 order by i.created_at desc limit 100")).rows : [];
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host") || "localhost:3000";
  const base = `${/^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(host) ? "http" : "https"}://${host}/api/v1`;
  const example = `curl -X POST ${base}/invoices \\
  -H "Authorization: Bearer ak_..." \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: order-10045" \\
  -d '{
    "external_id": "order-10045",
    "party": { "name": "Клиент ЕООД", "eik": "131468980", "vat_no": "BG131468980", "email": "buh@klient.bg" },
    "due_days": 14,
    "lines": [
      { "description": "Ябълков сок 1 л", "qty": 24, "unit": "бр.", "price": 2.50, "vat_rate": 20 },
      { "description": "Доставка", "price": 10, "vat_rate": 20, "category": "services" }
    ]
  }'`;
  return (
    <>
      <Link href="/settings" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} />Настройки</Link>
      <PageHeader title="API за външни системи" subtitle="Онлайн магазин, CRM или друга програма създава фактури тук автоматично, без преписване" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          {pending.length > 0 && <Card className="p-5">
            <h2 className="font-semibold">Заявки с непотвърден резултат</h2>
            <p className="mt-1 text-sm text-amber-900">Заявката може още да се обработва или да е прекъснала след изпълнение. Проверете фактурите и изпращанията, преди да изпратите нова заявка с друг ключ. Повторението със същия ключ остава блокирано.</p>
            <ul className="mt-3 divide-y divide-slate-100">{pending.map((p, i) => <li key={i} className="break-all py-2 text-sm"><strong>{p.name}</strong> · {p.created_at} · {p.idem}</li>)}</ul>
          </Card>}
          <Card className="p-5">
            <h2 className="font-semibold">Ключове</h2>
            <p className="mt-1 text-sm text-slate-600">Всеки ключ е само за тази фирма. Направете отделен ключ за всяка система, за да можете да спрете само нея.</p>
            <div className="mt-4"><NewKey disabled={!owner} /></div>
            {!owner && <p className="mt-2 text-sm text-slate-500">Само собственикът създава и спира ключове.</p>}
            <div className="mt-5 divide-y divide-slate-100">
              {keys.length === 0 && <p className="py-3 text-sm text-slate-500">Още няма ключове.</p>}
              {keys.map((k) => {
                const a: RowAction[] = k.revoked_at
                  ? [{ label: "Изтрий", action: deleteKeyAction, fields: { id: k.id }, danger: true, confirm: "Ключът ще се изтрие от списъка." }]
                  : [{ label: "Спри ключа", action: revokeKeyAction, fields: { id: k.id }, icon: "lock", danger: true, confirm: "Системата с този ключ веднага губи достъп. Не може да се върне; ще трябва нов ключ." }];
                return (
                  <div key={k.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium">{k.name}{k.revoked_at ? <Badge tone="red">спрян</Badge> : <Badge tone={k.scope === "write" ? "green" : "slate"}>{k.scope === "write" ? "създава и чете" : "само чете"}</Badge>}</p>
                      <p className="truncate font-mono text-xs text-slate-500">{k.prefix}</p>
                      <p className="text-xs text-slate-500">създаден {k.created_at}{k.created_by ? ` от ${k.created_by}` : ""} · {k.last_used_at ? `последно ползван ${k.last_used_at} (${k.uses} заявки)` : "още не е ползван"}{k.revoked_at ? ` · спрян ${k.revoked_at}` : ""}</p>
                    </div>
                    {owner && <RowMenu actions={a} label={`Действия за ${k.name}`} slots={0} />}
                  </div>
                );
              })}
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold">Как се ползва</h2>
            <p className="mt-1 text-sm text-slate-600">Адрес: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{base}</code>. Ключът се праща в заглавката <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">Authorization: Bearer ak_...</code>. Цените са без ДДС, в евро (или в посочената валута), с точка.</p>
            <h3 className="mt-4 text-sm font-semibold">1. Издадена фактура от JSON</h3>
            <p className="mt-1 text-sm text-slate-600">Номерът се взема сам (следващият свободен). Клиентът се намира по ЕИК или ДДС номер, а ако е нов, се добавя. Фактурата се осчетоводява веднага и влиза в дневника за продажбите.</p>
            <Code>{example}</Code>
            <h3 className="mt-4 text-sm font-semibold">2. Кредитно известие</h3>
            <Code>{`{ "type": "credit", "ref_invoice_id": 42, "party_id": 7,
  "lines": [{ "description": "Върната стока", "qty": 2, "price": 2.50 }] }`}</Code>
            <h3 className="mt-4 text-sm font-semibold">3. Получена фактура (покупка)</h3>
            <Code>{`{ "kind": "in", "number": "0000004711", "date": "2026-11-20",
  "party": { "name": "Доставчик АД", "eik": "121604974" },
  "category": "materials",
  "lines": [{ "description": "Опаковки", "qty": 1000, "price": 0.12 }] }`}</Code>
            <h3 className="mt-4 text-sm font-semibold">4. Електронна фактура (XML или PDF)</h3>
            <p className="mt-1 text-sm text-slate-600">Изпратете UBL или CII файла както е. Ако продавачът е вашата фирма, става издадена фактура. Ако е от доставчик, отива в „Получени е-фактури“ за преглед (с <code className="text-xs">?import=1</code> се записва веднага).</p>
            <Code>{`curl -X POST "${base}/invoices?import=1" \\
  -H "Authorization: Bearer ak_..." \\
  -H "Content-Type: application/xml" \\
  --data-binary @faktura.xml`}</Code>
            <h3 className="mt-4 text-sm font-semibold">5. Четене, XML, изпращане, анулиране</h3>
            <Code>{`GET  ${base}/invoices?kind=out&from=2026-11-01&limit=50
GET  ${base}/invoices/42
GET  ${base}/invoices/42/ubl          → е-фактура (XML)
POST ${base}/invoices/42/send         {"to": "buh@klient.bg"}
POST ${base}/invoices/42/annul        {"reason": "Грешен клиент"}`}</Code>
            <a href="/api/v1/openapi.json" target="_blank" className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50"><Download size={16} />Пълно описание (OpenAPI)</a>
          </Card>
        </div>
        <div className="space-y-4">
          <Explain title="Защита от двойни фактури">
            Ако връзката прекъсне и системата изпрати същата заявка отново, втора фактура няма да се създаде, стига да има заглавка Idempotency-Key или поле external_id (напр. номера на поръчката). Повторната заявка връща вече създадената фактура.
          </Explain>
          <Explain title="Грешки">
            При грешка API връща код и обяснение на български, напр. 422 с полето, което е грешно, 409 при зает номер или приключен по ДДС месец, 401 при грешен ключ. До 120 заявки в минута на ключ.
          </Explain>
          <Explain title="Какво не може">
            През API не се трият издадени фактури: те се анулират и номерът остава зает, както изисква законът. Не може да се пише в месец, приключен по ДДС или заключен.
          </Explain>
        </div>
      </div>
    </>
  );
}
