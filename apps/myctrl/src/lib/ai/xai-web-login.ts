import { getProviderConfig, setProviderConfig } from '@/lib/storage/provider-store';
import type { ProviderOAuthTokens } from '@/lib/storage-types';
import { createPkcePair, randomOAuthValue } from './oauth-pkce';
import { resolveStoredModelId } from './providers';
import { postXaiOAuth } from './xai-oauth';
import { XAI_WEB_CALLBACK_PATH } from './xai-oauth-protocol';

const LOGIN_KEY = 'myctrl.xai.web-login';

interface WebLogin {
  state: string;
  verifier: string;
  returnTo: string;
  expiresAt: number;
  model?: string;
}

export async function beginXaiWebLogin(clientId: string, model: string | undefined, signal: AbortSignal) {
  const { verifier, challenge } = await createPkcePair();
  if (signal.aborted) return;
  const state = randomOAuthValue();
  const returnTo = new URL(location.href);
  returnTo.searchParams.set('myctrl-open', 'grok');
  const login: WebLogin = { state, verifier, returnTo: returnTo.href, model, expiresAt: Date.now() + 30 * 60_000 };
  try {
    sessionStorage.setItem(LOGIN_KEY, JSON.stringify(login));
  } catch {
    throw new Error('Allow site storage in this tab and try signing in again.');
  }

  const auth = new URL('https://auth.x.ai/oauth2/authorize');
  auth.search = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: new URL(XAI_WEB_CALLBACK_PATH, location.origin).href,
    scope: 'openid offline_access api:access',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  location.assign(auth.href);
}

export function cancelXaiWebLogin(): void {
  try {
    sessionStorage.removeItem(LOGIN_KEY);
  } catch {
    // Site storage may be disabled.
  }
}

export function takeXaiWebLogin(state: string | null): WebLogin | null {
  const raw = sessionStorage.getItem(LOGIN_KEY);
  if (!raw) return null;
  try {
    const login: WebLogin = JSON.parse(raw);
    const returnTo = new URL(login.returnTo);
    if (!Number.isFinite(login.expiresAt) || login.expiresAt <= Date.now() ||
        !/^[A-Za-z0-9_-]{43}$/.test(login.verifier) || returnTo.origin !== location.origin ||
        !['http:', 'https:'].includes(returnTo.protocol)) {
      sessionStorage.removeItem(LOGIN_KEY);
      return null;
    }
    if (!state || state !== login.state) return null;
    sessionStorage.removeItem(LOGIN_KEY);
    return login;
  } catch {
    sessionStorage.removeItem(LOGIN_KEY);
    return null;
  }
}

export async function finishXaiWebLogin(login: WebLogin, code: string) {
  const { tokens } = await postXaiOAuth<{ tokens: ProviderOAuthTokens }>({
    action: 'exchange', code, verifier: login.verifier,
  });
  const existing = await getProviderConfig('grok');
  // Subscription tokens belong to xAI's official endpoint.
  await setProviderConfig({
    providerId: 'grok',
    authType: 'oauth',
    oauth: tokens,
    apiKey: existing?.apiKey,
    model: resolveStoredModelId('grok', login.model ?? existing?.model),
    isDefault: existing?.isDefault,
  });
}
