import { ProviderError } from './providerHttp.js';
import { getConfiguredProviders } from './providers/index.js';

const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);

export async function sendWithFailover(email, { providers = getConfiguredProviders(), onAttempt = async () => {} } = {}) {
  if (!validEmail(email.to)) {
    return { success: false, provider: null, messageId: null, attempts: [], error: { code: 'INVALID_RECIPIENT', message: 'Recipient email address is invalid' } };
  }
  if (!email.subject || /[\r\n]/.test(email.subject)) {
    return { success: false, provider: null, messageId: null, attempts: [], error: { code: 'INVALID_SUBJECT', message: 'Email subject is invalid' } };
  }

  const attempts = [];
  for (const provider of providers) {
    console.info(`[EMAIL] Order ${email.metadata.orderId} — trying provider: ${provider.name}`);
    try {
      const result = await provider.sendEmail(email);
      if (!result?.success) throw new ProviderError(provider.name, 'INVALID_PROVIDER_RESPONSE', 'Provider did not confirm acceptance', true);
      const attempt = { provider: provider.name, status: 'sent', code: null, error: null, messageId: result.messageId || null, attemptedAt: new Date() };
      attempts.push(attempt);
      await onAttempt(attempt);
      console.info(`[EMAIL] Order ${email.metadata.orderId} — ${provider.name} accepted message${result.messageId ? ` ${result.messageId}` : ''}`);
      return { success: true, provider: provider.name, messageId: result.messageId || null, attempts, error: null };
    } catch (error) {
      const code = error.code || error.status || 'PROVIDER_ERROR';
      const message = error.message || 'Provider request failed';
      const attempt = { provider: provider.name, status: 'failed', code: String(code), error: message, messageId: null, attemptedAt: new Date() };
      attempts.push(attempt);
      await onAttempt(attempt);
      console.warn(`[EMAIL] Order ${email.metadata.orderId} — ${provider.name} failed (${code})`);
      if (error.retryable === false && ![401, 403].includes(Number(error.status)) && !['NOT_CONFIGURED', 'INVALID_API_KEY', 'AUTHENTICATION_FAILED', '401', '403'].includes(String(code))) {
        return { success: false, provider: provider.name, messageId: null, attempts, error: { code: String(code), message } };
      }
    }
  }
  return {
    success: false, provider: null, messageId: null, attempts,
    error: { code: attempts.length ? 'ALL_PROVIDERS_FAILED' : 'NO_PROVIDER_CONFIGURED', message: attempts.length ? 'All configured email providers failed' : 'No enabled email provider is configured' },
  };
}
