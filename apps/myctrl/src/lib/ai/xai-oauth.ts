/**
 * xAI device-code OAuth (SuperGrok / X Premium).
 *
 * Mirrors earendil-works/pi: poll auth.x.ai via our worker proxy, then send the
 * access token to api.x.ai as a Bearer credential.
 */

import type { ProviderOAuthTokens } from '@/lib/storage-types';
import type { XaiDeviceCode } from './xai-oauth-protocol';
import { savePendingXaiLogin, type PendingXaiLogin } from './xai-pending-login';

export const XAI_OAUTH_LOGIN_LABEL = 'Sign in with SuperGrok or X Premium';

export type XaiDeviceAuthorization = XaiDeviceCode;

export type XaiDevicePollResult =
  | { status: 'pending' }
  | { status: 'slow_down'; intervalSeconds?: number }
  | { status: 'complete'; tokens: ProviderOAuthTokens }
  | { status: 'failed'; message: string };

export type XaiDeviceLoginFlowResult =
  | { status: 'complete'; tokens: ProviderOAuthTokens }
  | { status: 'failed'; message: string }
  | { status: 'cancelled' };

export async function postXaiOAuth<T>(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch('/api/oauth/xai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const payload = await response.json().catch(() => ({})) as {
    error?: string;
    [key: string]: unknown;
  };
  if (!response.ok) {
    throw new Error(payload.error || `xAI OAuth failed (${response.status})`);
  }
  return payload as T;
}

export async function startXaiDeviceLogin(signal?: AbortSignal): Promise<XaiDeviceAuthorization> {
  return postXaiOAuth<XaiDeviceAuthorization>({ action: 'device' }, signal);
}

export async function pollXaiDeviceLogin(
  deviceCode: string,
  signal?: AbortSignal,
): Promise<XaiDevicePollResult> {
  return postXaiOAuth<XaiDevicePollResult>({ action: 'poll', deviceCode }, signal);
}

export async function refreshXaiOAuth(
  { refreshToken, client }: ProviderOAuthTokens,
  signal?: AbortSignal,
): Promise<ProviderOAuthTokens> {
  const result = await postXaiOAuth<{ tokens: ProviderOAuthTokens }>(
    {
      action: 'refresh',
      refreshToken,
      client,
    },
    signal,
  );
  return result.tokens;
}

export function xaiAccessTokenIsFresh(tokens: ProviderOAuthTokens, skewMs = 60_000): boolean {
  return Boolean(tokens.accessToken) && tokens.expiresAt > Date.now() + skewMs;
}

/** Resume the original grant after a tab reload, including its expiry and polling interval. */
export async function runXaiDeviceLoginFlow(options: {
  onDevice: (device: XaiDeviceAuthorization) => void;
  pending?: PendingXaiLogin;
  model?: string;
  signal: AbortSignal;
}): Promise<XaiDeviceLoginFlowResult> {
  const { signal } = options;
  if (signal.aborted) return { status: 'cancelled' };
  let login = options.pending;
  if (!login) {
    const device = await startXaiDeviceLogin(signal);
    if (signal.aborted) return { status: 'cancelled' };
    const now = Date.now();
    const intervalSeconds = Math.max(1, device.intervalSeconds);
    login = {
      ...device,
      intervalSeconds,
      model: options.model,
      page: location.pathname + location.search,
      expiresAt: now + device.expiresInSeconds * 1000,
      nextPollAt: now + intervalSeconds * 1000,
    };
    savePendingXaiLogin(login);
  }
  options.onDevice(login);

  while (Date.now() < login.expiresAt) {
    await waitUntil(Math.min(login.nextPollAt, login.expiresAt), signal);
    if (signal.aborted) return { status: 'cancelled' };
    if (Date.now() >= login.expiresAt) break;

    // A reload during the request must also respect the provider's rate limit.
    login.nextPollAt = Date.now() + login.intervalSeconds * 1000;
    savePendingXaiLogin(login);
    let result: XaiDevicePollResult;
    try {
      result = await pollXaiDeviceLogin(login.deviceCode, signal);
    } catch (err) {
      if (signal.aborted) return { status: 'cancelled' };
      // Mobile browsers may drop an in-flight fetch while the app is in the background.
      if (err instanceof TypeError || (err instanceof Error && err.name === 'AbortError')) {
        login.intervalSeconds *= 2;
        login.nextPollAt = Date.now() + login.intervalSeconds * 1000;
        savePendingXaiLogin(login);
        continue;
      }
      throw err;
    }
    if (signal.aborted) return { status: 'cancelled' };

    if (result.status === 'complete' || result.status === 'failed') return result;
    if (result.status === 'slow_down') {
      login.intervalSeconds = Math.max(login.intervalSeconds + 5, result.intervalSeconds ?? 0);
    }
    login.nextPollAt = Date.now() + login.intervalSeconds * 1000;
    savePendingXaiLogin(login);
  }

  return { status: 'failed', message: 'Sign-in timed out. Start again.' };
}

function waitUntil(deadline: number, signal: AbortSignal): Promise<void> {
  const remaining = deadline - Date.now();
  if (remaining <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    function finish() {
      clearTimeout(timer);
      window.removeEventListener('pageshow', checkTime);
      window.removeEventListener('focus', checkTime);
      document.removeEventListener('visibilitychange', checkTime);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    function checkTime() {
      if (Date.now() >= deadline) finish();
    }
    const timer = setTimeout(finish, remaining);
    window.addEventListener('pageshow', checkTime);
    window.addEventListener('focus', checkTime);
    document.addEventListener('visibilitychange', checkTime);
    signal.addEventListener('abort', finish, { once: true });
  });
}
