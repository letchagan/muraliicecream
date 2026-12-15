import { missingCredential, postJson } from '../providerHttp.js';

export const brevoProvider = {
  name: 'brevo',
  enabled: () => process.env.EMAIL_PROVIDER_BREVO_ENABLED !== 'false',
  configured: () => Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM_ADDRESS),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const result = await postJson({
      provider: this.name,
      url: 'https://api.brevo.com/v3/smtp/email',
      headers: { 'api-key': process.env.BREVO_API_KEY, accept: 'application/json' },
      body: {
        sender: { name: process.env.EMAIL_FROM_NAME || 'Murali Icecream', email: process.env.EMAIL_FROM_ADDRESS },
        to: [{ email: email.to }], subject: email.subject,
        htmlContent: email.html, textContent: email.text,
        headers: { 'X-Mailin-custom': `order:${email.metadata.orderId};type:${email.metadata.type}` },
      },
    });
    return { success: true, provider: this.name, messageId: result.messageId || null, error: null };
  },
};
