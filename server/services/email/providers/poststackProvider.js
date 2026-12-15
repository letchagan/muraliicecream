import { missingCredential, postJson } from '../providerHttp.js';

export const poststackProvider = {
  name: 'poststack',
  enabled: () => process.env.EMAIL_PROVIDER_POSTSTACK_ENABLED !== 'false',
  configured: () => Boolean(process.env.POSTSTACK_API_KEY && process.env.EMAIL_FROM_ADDRESS),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const result = await postJson({
      provider: this.name,
      url: 'https://api.poststack.dev/emails',
      headers: { authorization: `Bearer ${process.env.POSTSTACK_API_KEY}` },
      body: {
        from: `${process.env.EMAIL_FROM_NAME || 'Murali Icecream'} <${process.env.EMAIL_FROM_ADDRESS}>`,
        to: [email.to], subject: email.subject, html: email.html, text: email.text,
      },
    });
    return { success: true, provider: this.name, messageId: result.id || null, error: null };
  },
};
