import { missingCredential, postJson } from '../providerHttp.js';

export const mailtrapProvider = {
  name: 'mailtrap',
  enabled: () => process.env.EMAIL_PROVIDER_MAILTRAP_ENABLED !== 'false',
  configured: () => Boolean(process.env.MAILTRAP_API_KEY && process.env.EMAIL_FROM_ADDRESS),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const result = await postJson({
      provider: this.name,
      url: 'https://send.api.mailtrap.io/api/send',
      headers: { 'api-token': process.env.MAILTRAP_API_KEY },
      body: {
        from: { email: process.env.EMAIL_FROM_ADDRESS, name: process.env.EMAIL_FROM_NAME || 'Murali Icecream' },
        to: [{ email: email.to }], subject: email.subject, html: email.html, text: email.text,
        category: `order-${email.metadata.type.toLowerCase()}`,
        custom_variables: { order_id: email.metadata.orderId },
      },
    });
    return { success: true, provider: this.name, messageId: result.message_ids?.[0] || null, error: null };
  },
};
