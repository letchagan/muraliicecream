import { missingCredential, postJson } from '../providerHttp.js';

const fromAddress = () => process.env.EMAIL_FROM_ADDRESS || process.env.RESEND_FROM_EMAIL;

export const resendProvider = {
  name: 'resend',
  enabled: () => process.env.EMAIL_PROVIDER_RESEND_ENABLED !== 'false',
  configured: () => Boolean(process.env.RESEND_API_KEY && fromAddress()),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const replyTo = process.env.EMAIL_SUPPORT_ADDRESS;
    const result = await postJson({
      provider: this.name,
      url: 'https://api.resend.com/emails',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: {
        from: `${process.env.EMAIL_FROM_NAME || 'Murali Icecream'} <${fromAddress()}>`,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        tags: [
          { name: 'order', value: String(email.metadata.orderId).replace(/[^A-Za-z0-9_-]/g, '_') },
          { name: 'type', value: String(email.metadata.type).replace(/[^A-Za-z0-9_-]/g, '_') },
        ],
      },
    });
    return { success: true, provider: this.name, messageId: result.id || null, error: null };
  },
};
