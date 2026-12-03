import { test } from "node:test";
import assert from "node:assert/strict";
import { mailErrorDetails, mailErrorMessage } from "../src/lib/mail-errors.ts";

test("съобщенията описват неуспеха, без да показват данни от сървъра", () => {
  const tls = { port: 465, secure: true };
  assert.match(mailErrorMessage({ code: "EAUTH", message: "secret" }, tls), /удостоверяването/);
  assert.match(mailErrorMessage({ code: "ERR_TLS_CERT_ALTNAME_INVALID" }, tls), /сертификат/);
  assert.match(mailErrorMessage({}, { port: 465, secure: false, ignoreTLS: true }), /465.*SSL\/TLS/);
  assert.doesNotMatch(mailErrorMessage({ code: "EAUTH", message: "secret" }, tls), /secret/);
});

test("техническите детайли не извеждат текст или съдържание на удостоверяването", () => {
  const details = mailErrorDetails({ code: "EAUTH", command: "AUTH PLAIN secret", responseCode: 535, response: "secret", message: "secret" });
  assert.equal(details, "Код: EAUTH · Етап: AUTH · SMTP статус: 535");
  assert.doesNotMatch(details, /secret/i);
});
