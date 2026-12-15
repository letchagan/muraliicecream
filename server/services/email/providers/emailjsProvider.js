import { missingCredential, postJson } from '../providerHttp.js';

export const emailjsProvider = {
  name: 'emailjs',
  enabled: () => process.env.EMAIL_PROVIDER_EMAILJS_ENABLED === 'true',
  configured: () => Boolean(process.env.EMAILJS_SERVICE_ID && process.env.EMAILJS_TEMPLATE_ID && process.env.EMAILJS_PUBLIC_KEY && process.env.EMAILJS_PRIVATE_KEY),
  async sendEmail(email) {
    if (!this.configured()) missingCredential(this.name);
    const result = await postJson({
      provider: this.name,
      url: 'https://api.emailjs.com/api/v1.0/email/send',
      body: {
        service_id: process.env.EMAILJS_SERVICE_ID,
        template_id: process.env.EMAILJS_TEMPLATE_ID,
        user_id: process.env.EMAILJS_PUBLIC_KEY,
        accessToken: process.env.EMAILJS_PRIVATE_KEY,
        template_params: {
          to_email: email.to,
          subject: email.subject,
          html_content: email.html,
          text_content: email.text,
          order_id: email.metadata.orderId,
          notification_type: email.metadata.type,
        },
      },
    });
    return { success: true, provider: this.name, messageId: result.messageId || null, error: null };
  },
};
