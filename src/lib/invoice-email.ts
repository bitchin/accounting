const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Шаблонът не включва данни, които не са потвърдени от фактурата. */
export function invoiceEmail(company: string, number: string, pdf: boolean) {
  const subject = `Фактура № ${number} от ${company}`;
  const attachments = pdf ? "Към писмото са приложени PDF за преглед и електронна фактура във формат XML." : "Към писмото е приложена електронна фактура във формат XML.";
  const text = `Здравейте,\n\nИзпращаме Ви фактура № ${number} от ${company}.\n${attachments}\n\nБлагодарим Ви!\n${company}`;
  const html = `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a"><table role="presentation" style="width:100%;max-width:600px;margin:auto;border-collapse:collapse;background:#fff;border-radius:12px"><tr><td style="padding:28px 32px;border-bottom:4px solid #059669"><p style="margin:0;color:#047857;font-size:13px;font-weight:bold">${escapeHtml(company)}</p><h1 style="margin:14px 0 0;font-size:24px">Фактура № ${escapeHtml(number)}</h1></td></tr><tr><td style="padding:28px 32px;font-size:15px;line-height:1.6"><p style="margin:0 0 16px">Здравейте,</p><p style="margin:0 0 16px">Изпращаме Ви фактура № <strong>${escapeHtml(number)}</strong> от ${escapeHtml(company)}.</p><p style="margin:0 0 24px">${escapeHtml(attachments)}</p><p style="margin:0">Благодарим Ви!<br><strong>${escapeHtml(company)}</strong></p></td></tr></table></body></html>`;
  return { subject, text, html };
}
