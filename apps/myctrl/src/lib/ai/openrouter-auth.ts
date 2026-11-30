import { resolveStoredModelId } from './providers';
import { getProviderConfig, setProviderConfig } from '@/lib/storage/provider-store';

const CALLBACK_PATH = '/api/oauth/openrouter/callback/';
const LOGIN_KEY = 'myctrl.openrouter.login';

export type OpenRouterReturnView = 'voice' | 'settings';

interface PendingLogin {
  verifier: string;
  returnTo: string;
  startedAt: number;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function beginOpenRouterLogin(view: OpenRouterReturnView): Promise<void> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const returnTo = new URL(location.href);
  returnTo.searchParams.set('myctrl-open', view);
  const pending: PendingLogin = { verifier, returnTo: returnTo.href, startedAt: Date.now() };
  sessionStorage.setItem(LOGIN_KEY, JSON.stringify(pending));

  const auth = new URL('https://openrouter.ai/auth');
  auth.searchParams.set('callback_url', new URL(CALLBACK_PATH, location.origin).href);
  auth.searchParams.set('code_challenge', base64url(new Uint8Array(digest)));
  auth.searchParams.set('code_challenge_method', 'S256');
  location.assign(auth.href);
}

// Consume the verifier once. The provider enforces the challenge when the code is exchanged.
export function takeOpenRouterLogin(): PendingLogin | null {
  const raw = sessionStorage.getItem(LOGIN_KEY);
  sessionStorage.removeItem(LOGIN_KEY);
  if (!raw) return null;
  try {
    const pending = JSON.parse(raw);
    if (typeof pending.verifier !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(pending.verifier) ||
        !Number.isFinite(pending.startedAt) || Date.now() - pending.startedAt > 30 * 60_000 ||
        new URL(pending.returnTo).origin !== location.origin) return null;
    return pending;
  } catch {
    return null;
  }
}

export async function connectOpenRouterAccount(code: string, verifier: string): Promise<void> {
  const response = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('OpenRouter could not complete sign-in. Return to MyCtrl and try again.');
  const { key } = await response.json();
  if (typeof key !== 'string' || !key.startsWith('sk-or-')) {
    throw new Error('OpenRouter did not return a usable account key. Please try again.');
  }
  const existing = await getProviderConfig('openrouter');
  // Bind an account key to the official endpoint, even after a custom provider configuration.
  await setProviderConfig({
    providerId: 'openrouter',
    apiKey: key,
    authType: 'api-key',
    model: resolveStoredModelId('openrouter', existing?.apiKey ? existing.model : undefined),
    isDefault: existing?.isDefault,
  });
}
