/**
 * WhatsApp Cloud API notification.
 * A failure here NEVER fails the lead — the lead is already saved.
 */
export interface EnquiryNotification {
  to: string;
  schoolName: string;
  studentName: string;
  className: string;
  phone: string;
  reference: string;
}

function normalizeNumber(n: string): string {
  return n.replace(/[^\d]/g, '');
}

export async function sendEnquiryNotification(
  payload: EnquiryNotification,
): Promise<{ sent: boolean; skipped?: string; error?: string }> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const to = normalizeNumber(payload.to);

  if (!token || !phoneId) return { sent: false, skipped: 'whatsapp_not_configured' };
  if (!to) return { sent: false, skipped: 'tenant_whatsapp_number_missing' };

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const template = process.env.WHATSAPP_TEMPLATE_NAME;

  const body = template
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'hi' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: payload.schoolName },
                { type: 'text', text: payload.studentName },
                { type: 'text', text: payload.className },
                { type: 'text', text: payload.phone },
                { type: 'text', text: payload.reference },
              ],
            },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: {
          preview_url: false,
          body:
            `New admission enquiry — ${payload.schoolName}\n` +
            `Student: ${payload.studentName}\nClass: ${payload.className}\n` +
            `Phone: ${payload.phone}\nReference: ${payload.reference}`,
        },
      };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.error('[whatsapp] send failed', res.status, text.slice(0, 300));
      return { sent: false, error: `http_${res.status}` };
    }
    return { sent: true };
  } catch (e) {
    console.error('[whatsapp] send threw', e);
    return { sent: false, error: 'network' };
  }
}
