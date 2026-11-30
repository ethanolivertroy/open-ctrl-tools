import { refreshXaiOAuth, xaiAccessTokenIsFresh } from '@/lib/ai/xai-oauth';
import { getProviderConfig, setProviderConfig } from '@/lib/storage/provider-store';
import type { ProviderConfigRecord } from '@/lib/storage-types';

const inFlightRefresh = new Map<string, Promise<string>>();

export async function ensureFreshXaiAccessToken(
  config: ProviderConfigRecord,
): Promise<string> {
  const oauth = config.oauth;
  if (!oauth?.refreshToken) {
    throw new Error('No SuperGrok / X Premium session is saved.');
  }

  if (xaiAccessTokenIsFresh(oauth)) {
    return oauth.accessToken;
  }

  const key = config.providerId;
  const existingRefresh = inFlightRefresh.get(key);
  if (existingRefresh) {
    return existingRefresh;
  }

  const refreshPromise = (async () => {
    // Re-check latest persisted record in case another caller just refreshed or disconnected.
    const latestBefore = (await getProviderConfig(config.providerId)) ?? config;
    const currentOAuth = latestBefore.oauth;
    if (!currentOAuth?.refreshToken) {
      throw new Error('No SuperGrok / X Premium session is saved.');
    }
    if (xaiAccessTokenIsFresh(currentOAuth)) {
      return currentOAuth.accessToken;
    }

    const tokens = await refreshXaiOAuth(currentOAuth.refreshToken);
    const latestAfter = await getProviderConfig(config.providerId);
    // Do not resurrect OAuth if the user disconnected while refresh was in flight.
    if (latestAfter && latestAfter.oauth?.refreshToken) {
      await setProviderConfig({
        providerId: latestAfter.providerId,
        apiKey: latestAfter.apiKey,
        authType: 'oauth',
        oauth: tokens,
        model: latestAfter.model,
        baseUrl: latestAfter.baseUrl,
        isDefault: latestAfter.isDefault,
      });
    } else if (!latestAfter) {
      await setProviderConfig({
        providerId: config.providerId,
        apiKey: config.apiKey,
        authType: 'oauth',
        oauth: tokens,
        model: config.model,
        baseUrl: config.baseUrl,
        isDefault: config.isDefault,
      });
    }
    return tokens.accessToken;
  })().finally(() => {
    inFlightRefresh.delete(key);
  });

  inFlightRefresh.set(key, refreshPromise);
  return refreshPromise;
}

export async function resolveStoredGrokCredential(
  config: ProviderConfigRecord | null,
  fallbackApiKey?: string,
): Promise<string | undefined> {
  if (config?.oauth?.refreshToken) {
    return ensureFreshXaiAccessToken(config);
  }
  return config?.apiKey || fallbackApiKey || undefined;
}

export async function resolveGrokCredentialForProvider(
  fallbackApiKey?: string,
): Promise<string | undefined> {
  const config = await getProviderConfig('grok');
  return resolveStoredGrokCredential(config, fallbackApiKey);
}
