import { resendProvider } from './resendProvider.js';
import { brevoProvider } from './brevoProvider.js';
import { poststackProvider } from './poststackProvider.js';
import { mailtrapProvider } from './mailtrapProvider.js';
import { smtpfastProvider } from './smtpfastProvider.js';
import { emailjsProvider } from './emailjsProvider.js';

const providers = [resendProvider, brevoProvider, poststackProvider, mailtrapProvider, smtpfastProvider, emailjsProvider];

export function getProviderHealth() {
  return Object.fromEntries(providers.map(provider => [provider.name, {
    enabled: provider.enabled(),
    configured: provider.configured(),
  }]));
}

export function getConfiguredProviders() {
  return providers
    .filter(provider => provider.enabled() && provider.configured())
    .slice();
}
