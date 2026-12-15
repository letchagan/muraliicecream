export class ProviderError extends Error {
  constructor(provider, code, message, retryable) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.code = String(code || 'PROVIDER_ERROR');
    this.retryable = Boolean(retryable);
  }
}

export async function postJson({ provider, url, headers, body, timeoutMs = 12000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }

    if (!response.ok) {
      const code = data.code || data.error || response.status;
      const message = `Provider returned HTTP ${response.status}`;
      const retryable = response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500;
      const providerError = new ProviderError(provider, code, message, retryable);
      providerError.status = response.status;
      throw providerError;
    }
    return data;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    const timedOut = error.name === 'AbortError';
    throw new ProviderError(provider, timedOut ? 'TIMEOUT' : 'NETWORK_ERROR', timedOut ? 'Provider request timed out' : 'Provider request failed', true);
  } finally {
    clearTimeout(timer);
  }
}

export function missingCredential(provider) {
  throw new ProviderError(provider, 'NOT_CONFIGURED', 'Provider is not configured', false);
}
