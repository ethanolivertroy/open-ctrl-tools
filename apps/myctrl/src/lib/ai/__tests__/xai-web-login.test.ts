import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginXaiWebLogin, finishXaiWebLogin, takeXaiWebLogin } from '../xai-web-login';
import { getProviderConfig, setProviderConfig } from '@/lib/storage/provider-store';

vi.mock('@/lib/storage/provider-store', () => ({ getProviderConfig: vi.fn(), setProviderConfig: vi.fn() }));

const page = { origin: 'https://myctrl.tools', href: 'https://myctrl.tools/controls/?q=one#details', assign: vi.fn() };
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.clearAllMocks();
  vi.stubGlobal('location', page);
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function authorize() {
  await beginXaiWebLogin('registered-web-client', undefined, new AbortController().signal);
  return new URL(page.assign.mock.lastCall![0]);
}

it('binds the same-tab return to a single PKCE challenge and state', async () => {
  const auth = await authorize();
  expect(auth.origin + auth.pathname).toBe('https://auth.x.ai/oauth2/authorize');
  expect(auth.searchParams.get('client_id')).toBe('registered-web-client');
  expect(auth.searchParams.get('redirect_uri')).toBe('https://myctrl.tools/api/oauth/xai/callback/');
  expect(takeXaiWebLogin('different-attempt')).toBeNull();
  const login = takeXaiWebLogin(auth.searchParams.get('state'))!;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(login.verifier));
  expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
  expect(auth.searchParams.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'));
  expect(auth.href).not.toContain(login.verifier);
  expect(login.returnTo).toBe('https://myctrl.tools/controls/?q=one&myctrl-open=grok#details');
  expect(takeXaiWebLogin(login.state)).toBeNull();
});

it('rejects expired logins and foreign return destinations', async () => {
  vi.useFakeTimers();
  const first = await authorize();
  vi.advanceTimersByTime(30 * 60_000);
  expect(takeXaiWebLogin(first.searchParams.get('state'))).toBeNull();
  const next = await authorize();
  const [key, value] = [...storage.entries()][0];
  storage.set(key, JSON.stringify({ ...JSON.parse(value), returnTo: 'https://example.com/' }));
  expect(takeXaiWebLogin(next.searchParams.get('state'))).toBeNull();
});

it('saves a completed exchange without sending the subscription to a saved custom endpoint', async () => {
  const auth = await authorize();
  const login = takeXaiWebLogin(auth.searchParams.get('state'))!;
  const tokens = { accessToken: 'test-access', refreshToken: 'test-refresh', expiresAt: 1234, client: 'web' };
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ tokens }));
  vi.stubGlobal('fetch', request);
  vi.mocked(getProviderConfig).mockResolvedValue({
    providerId: 'grok', apiKey: 'saved-key', model: 'grok-4.7', baseUrl: 'https://custom.example', updatedAt: 42,
  });
  await finishXaiWebLogin(login, 'test-code');
  expect(request.mock.calls[0][0]).toBe('/api/oauth/xai');
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toEqual({
    action: 'exchange', code: 'test-code', verifier: login.verifier,
  });
  expect(setProviderConfig).toHaveBeenCalledWith(expect.objectContaining({ authType: 'oauth', apiKey: 'saved-key', oauth: tokens }));
  expect(vi.mocked(setProviderConfig).mock.calls[0][0].baseUrl).toBeUndefined();
});
