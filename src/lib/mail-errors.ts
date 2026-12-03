export function mailErrorMessage(error: unknown, settings: { port: number; secure: boolean; ignoreTLS?: boolean }) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (settings.port === 465 && settings.ignoreTLS) return "Порт 465 обикновено изисква SSL/TLS. Изберете SSL/TLS или използвайте друг порт за връзка без TLS.";
  if (code === "EAUTH") return "Сървърът отхвърли удостоверяването. Проверете потребителското име и паролата.";
  if (["ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "DEPTH_ZERO_SELF_SIGNED_CERT"].includes(code)) return "TLS сертификатът не е валиден за въведения сървър. Използвайте името, посочено от доставчика, и проверете сертификата.";
  if (["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(code)) return "Неуспешна връзка към SMTP сървъра. Проверете сървъра, порта и избраната защита.";
  return "Връзката не успя. Проверете сървъра, порта, защитата, потребителя и паролата.";
}

/** Само структурни полета: суровите отговори и текстът на грешката могат да съдържат чувствителни данни. */
export function mailErrorDetails(error: unknown): string {
  if (!error || typeof error !== "object") return "Няма допълнителен код от сървъра.";
  const e = error as { code?: unknown; command?: unknown; responseCode?: unknown };
  const code = typeof e.code === "string" && /^[A-Z0-9_]{1,48}$/.test(e.code) ? e.code : "";
  const command = typeof e.command === "string" ? e.command.toUpperCase().split(/\s+/)[0] : "";
  const stage = ["AUTH", "CONN", "EHLO", "HELO", "STARTTLS", "API", "CONNECTION"].includes(command) ? command : "";
  const response = Number(e.responseCode);
  return [code && `Код: ${code}`, stage && `Етап: ${stage}`, Number.isInteger(response) && response >= 100 && response <= 599 && `SMTP статус: ${response}`].filter(Boolean).join(" · ") || "Няма допълнителен код от сървъра.";
}
