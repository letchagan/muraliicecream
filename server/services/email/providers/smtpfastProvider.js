import { missingCredential, postJson } from '../providerHttp.js';

export const smtpfastProvider = {
  name: 'smtpfast',
  enabled: () => process.env.EMAIL_PROVIDER_SMTPFAST_ENABLED !== 'false',
  configured: () => Boolean(process.env.SMTPFAST_API_KEY && process.env.EMAIL_FROM_ADDRESS),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const result = await postJson({
      provider: this.name,
      url: 'https://smtpfa.st/api/v1/emails',
      headers: { authorization: `Bearer ${process.env.SMTPFAST_API_KEY}` },
      body: {
        from: `${process.env.EMAIL_FROM_NAME || 'Murali Icecream'} <${process.env.EMAIL_FROM_ADDRESS}>`,
        to: [email.to], subject: email.subject, html: email.html, text: email.text,
        tags: [
          { name: 'order_id', value: email.metadata.orderId },
          { name: 'notification_type', value: email.metadata.type },
        ],
      },
    });
    return { success: true, provider: this.name, messageId: result.id || null, error: null };
  },
};
