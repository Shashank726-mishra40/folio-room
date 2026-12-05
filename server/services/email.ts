import { CONFIG } from '../config.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  sentAt: string;
  provider: 'resend' | 'outbox';
}

export const emailOutbox: EmailMessage[] = [];

export async function sendOrderConfirmationEmail(params: {
  to: string;
  customerName: string;
  orderNumber: string;
  totalFormatted: string;
  downloadLinks: Array<{ title: string; url: string }>;
}): Promise<void> {
  const linksHtml = params.downloadLinks.length
    ? `<ul>${params.downloadLinks
        .map((l) => `<li><strong>${l.title}</strong>: <a href="${CONFIG.appUrl}${l.url}">Download PDF</a></li>`)
        .join('')}</ul>`
    : '<p>Your physical edition is being prepared for dispatch.</p>';

  const html = `
    <div style="font-family:Inter,sans-serif;color:#141414;background:#f4f1ea;padding:24px;">
      <h2>Thank you for your order, ${params.customerName}</h2>
      <p>Order <strong>${params.orderNumber}</strong> is confirmed. Total paid: <strong>${params.totalFormatted}</strong>.</p>
      ${linksHtml}
      <p style="color:#86827a;font-size:12px;">Folio Room · ${CONFIG.sellerName} (GSTIN: ${CONFIG.sellerGstin})</p>
    </div>
  `;

  if (CONFIG.resendApiKey && !CONFIG.resendApiKey.includes('replace_me')) {
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${CONFIG.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: CONFIG.emailFrom,
          to: [params.to],
          subject: `Folio Room Order ${params.orderNumber} Confirmed`,
          html
        })
      });
      emailOutbox.push({
        to: params.to,
        subject: `Folio Room Order ${params.orderNumber} Confirmed`,
        html,
        sentAt: new Date().toISOString(),
        provider: 'resend'
      });
      return;
    } catch {
      // fall through to local outbox log
    }
  }

  emailOutbox.push({
    to: params.to,
    subject: `Folio Room Order ${params.orderNumber} Confirmed`,
    html,
    sentAt: new Date().toISOString(),
    provider: 'outbox'
  });
}
