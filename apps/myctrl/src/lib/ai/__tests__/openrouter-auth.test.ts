import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginOpenRouterLogin, connectOpenRouterAccount, takeOpenRouterLogin } from '../openrouter-auth';
import { getProviderConfig, setProviderConfig } from '@/lib/storage/provider-store';

vi.mock('@/lib/storage/provider-store', () => ({ getProviderConfig: vi.fn(), setProviderConfig: vi.fn() }));

const location = { origin: 'https://myctrl.tools', href: 'https://myctrl.tools/controls/?q=one#details', assign: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  const storage = new Map<string, string>();
  vi.stubGlobal('location', location);
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.mocked(getProviderConfig).mockResolvedValue(null);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('sends a fresh S256 challenge and keeps the verifier and original page in the current tab', async () => {
  await beginOpenRouterLogin('voice');
  const authUrl = new URL(location.assign.mock.lastCall![0]);
  const login = takeOpenRouterLogin()!;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(login.verifier));
  expect(authUrl.origin + authUrl.pathname).toBe('https://openrouter.ai/auth');
  expect(authUrl.searchParams.get('code_challenge')).toBe(Buffer.from(hash).toString('base64url'));
  expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
  expect(authUrl.searchParams.get('callback_url')).toBe(location.origin + '/api/oauth/openrouter/callback/');
  expect(authUrl.href).not.toContain(login.verifier);
  expect(login.returnTo).toBe('https://myctrl.tools/controls/?q=one&myctrl-open=voice#details');
  expect(takeOpenRouterLogin()).toBeNull();

  await beginOpenRouterLogin('settings');
  expect(takeOpenRouterLogin()?.verifier).not.toBe(login.verifier);
});

it('expires an abandoned sign-in before it can be exchanged', async () => {
  vi.useFakeTimers();
  await beginOpenRouterLogin('voice');
  vi.advanceTimersByTime(31 * 60_000);
  expect(takeOpenRouterLogin()).toBeNull();
});

it('exchanges the code directly with OpenRouter and saves the free router for a new account', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ key: 'sk-or-test' }));
  vi.stubGlobal('fetch', request);
  await connectOpenRouterAccount('authorization-code', 'verifier');
  const [url, init] = request.mock.calls[0];
  expect(url).toBe('https://openrouter.ai/api/v1/auth/keys');
  expect(JSON.parse(String(init.body))).toEqual({
    code: 'authorization-code', code_verifier: 'verifier', code_challenge_method: 'S256',
  });
  expect(setProviderConfig).toHaveBeenCalledWith(expect.objectContaining({
    providerId: 'openrouter', apiKey: 'sk-or-test', model: 'openrouter/free',
  }));
});

it('does not replace an existing connection when approval fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })));
  await expect(connectOpenRouterAccount('denied', 'verifier')).rejects.toThrow('sign-in');
  expect(setProviderConfig).not.toHaveBeenCalled();
});
