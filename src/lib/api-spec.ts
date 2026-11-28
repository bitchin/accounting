// Описание на API (OpenAPI 3.1). Показва се в /settings/api и се сваля от /api/v1/openapi.json.

const err = { $ref: "#/components/schemas/Error" };
const inv = { $ref: "#/components/schemas/Invoice" };
const errors = {
  "401": { description: "Липсва или е невалиден ключ", content: { "application/json": { schema: err } } },
  "422": { description: "Невалидни данни (полето е в error.field)", content: { "application/json": { schema: err } } },
  "429": { description: "Твърде много заявки", content: { "application/json": { schema: err } } },
};

export const openApi = {
  openapi: "3.1.0",
  info: {
    title: "API за фактури",
    version: "1.0.0",
    description: "Създаване и четене на фактури от външна система (онлайн магазин, CRM, ERP). Суми в JSON са в единици валута с точка (12.50). Датите са ГГГГ-ММ-ДД.",
  },
  servers: [{ url: "/api/v1" }],
  security: [{ bearer: [] }],
  paths: {
    "/invoices": {
      get: {
        summary: "Списък с фактури",
        parameters: [
          { name: "kind", in: "query", schema: { enum: ["out", "in"] }, description: "out = издадени, in = получени" },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "to", in: "query", schema: { type: "string", format: "date" } },
          { name: "number", in: "query", schema: { type: "string" } },
          { name: "external_id", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", maximum: 200, default: 50 } },
          { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
        ],
        responses: { "200": { description: "Страница с фактури", content: { "application/json": { schema: { type: "object", properties: { data: { type: "array", items: inv }, has_more: { type: "boolean" }, next_offset: { type: ["integer", "null"] } } } } } }, ...errors },
      },
      post: {
        summary: "Нова фактура (JSON) или е-фактура (XML / PDF)",
        description: "JSON: издадена (kind=out, по подразбиране) или получена (kind=in) фактура, кредитно или дебитно известие. Номерът на издадените се взема автоматично.\n\nXML (Content-Type: application/xml, UBL или CII) или PDF с вграден XML (application/pdf): ако продавачът е вашата фирма, се създава издадена фактура; иначе файлът отива в „Получени е-фактури“ за преглед, а с ?import=1 веднага се записва като покупка.\n\nПовторение: изпратете заглавка Idempotency-Key (напр. номера на поръчката) или поле external_id. Втора заявка със същата стойност връща същата фактура, без да създава нова.",
        parameters: [
          { name: "Idempotency-Key", in: "header", schema: { type: "string", maxLength: 200 } },
          { name: "import", in: "query", schema: { enum: ["1"] }, description: "Само за XML/PDF: запиши получената е-фактура веднага като покупка" },
          { name: "category", in: "query", schema: { type: "string" }, description: "Само за XML/PDF с import=1: вид разход" },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/InvoiceInput" } },
            "application/xml": { schema: { type: "string" } },
            "application/pdf": { schema: { type: "string", format: "binary" } },
          },
        },
        responses: {
          "201": { description: "Създадена", content: { "application/json": { schema: inv } } },
          "200": { description: "Вече съществува (същия external_id или Idempotency-Key)", content: { "application/json": { schema: inv } } },
          "409": { description: "Конфликт или заявка със същия Idempotency-Key се обработва/е с неизвестен резултат. Проверете резултата преди нов опит." },
          "202": { description: "Е-фактурата е приета в „Получени“ и чака преглед" },
          "409": { description: "Дублиран номер или приключен месец", content: { "application/json": { schema: err } } },
          ...errors,
        },
      },
    },
    "/invoices/{id}": { get: { summary: "Една фактура", parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Фактурата", content: { "application/json": { schema: inv } } }, "404": { description: "Няма такава" } } } },
    "/invoices/{id}/ubl": { get: { summary: "Издадената фактура като е-фактура (UBL 2.1, EN 16931)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "XML", content: { "application/xml": {} } } } } },
    "/invoices/{id}/send": { post: { summary: "Изпрати е-фактурата по имейл", parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }], requestBody: { content: { "application/json": { schema: { type: "object", properties: { to: { type: "string", format: "email" } } } } } }, responses: { "200": { description: "Изпратена", content: { "application/json": { schema: inv } } }, ...errors } } },
    "/invoices/{id}/annul": { post: { summary: "Анулирай издаден документ (номерът остава зает)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["reason"], properties: { reason: { type: "string" } } } } } }, responses: { "200": { description: "Анулиран", content: { "application/json": { schema: inv } } }, "409": { description: "Месецът е приключен или има плащания" }, ...errors } } },
  },
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "Ключ от „API за външни системи“: Authorization: Bearer ak_..." } },
    schemas: {
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, field: { type: "string" } } } } },
      Line: {
        type: "object", required: ["description", "price"],
        properties: {
          description: { type: "string", maxLength: 300 },
          qty: { type: "number", default: 1 },
          unit: { type: "string", default: "бр.", examples: ["бр.", "кг", "ч.", "месец"] },
          price: { type: "number", description: "Единична цена без ДДС, във валутата на документа" },
          vat_rate: { enum: [20, 9, 0], default: 20 },
          vat_reason: { enum: ["vod", "export", "other0", "exempt", "nonreg"], description: "При 0%: vod = доставка в ЕС, export = износ, exempt = освободена, other0 = друга" },
          category: { type: "string", description: "Издадени: products, services, goods, other. Получени: виж видовете разходи в програмата" },
        },
      },
      Party: {
        type: "object", required: ["name"],
        properties: { name: { type: "string" }, eik: { type: "string" }, vat_no: { type: "string" }, country: { type: "string", default: "BG" }, email: { type: "string" }, address: { type: "string" } },
      },
      InvoiceInput: {
        type: "object", required: ["lines"],
        properties: {
          kind: { enum: ["out", "in"], default: "out" },
          type: { enum: ["invoice", "credit", "debit"], default: "invoice" },
          number: { type: "string", description: "Издадени: по желание (до 10 цифри), иначе следващият. Получени: задължителен" },
          date: { type: "string", format: "date", description: "По подразбиране днес" },
          due: { type: "string", format: "date" }, due_days: { type: "integer" },
          tax_date: { type: "string", format: "date", description: "Дата на данъчното събитие, ако е различна" },
          currency: { type: "string", default: "EUR" }, fx_rate: { type: "number", description: "Единици валута за 1 EUR; по подразбиране курсът на ЕЦБ в програмата" },
          external_id: { type: "string", description: "Ваш номер (напр. на поръчката). Пази от двойно създаване" },
          order_ref: { type: "string" }, buyer_ref: { type: "string" },
          ref_invoice_id: { type: "integer", description: "За известия: фактурата, към която е" }, ref_number: { type: "string" },
          party_id: { type: "integer" }, party: { $ref: "#/components/schemas/Party" },
          category: { type: "string" }, reverse_charge: { enum: ["vop", "services"], description: "Получени от ЕС без ДДС: самоначисляване" },
          lines: { type: "array", items: { $ref: "#/components/schemas/Line" } },
        },
      },
      Invoice: {
        type: "object",
        properties: {
          id: { type: "integer" }, kind: { enum: ["out", "in"] }, type: { enum: ["invoice", "credit", "debit"] }, number: { type: "string" },
          date: { type: "string" }, due: { type: "string" }, status: { enum: ["open", "paid", "overdue", "issued", "annulled"] },
          currency: { type: "string" }, party: { type: "object" }, lines: { type: "array" },
          totals_eur: { type: "object", properties: { net: { type: "number" }, vat: { type: "number" }, total: { type: "number" }, paid: { type: "number" }, due: { type: "number" } } },
          external_id: { type: ["string", "null"] }, links: { type: "object" },
        },
      },
    },
  },
} as const;
