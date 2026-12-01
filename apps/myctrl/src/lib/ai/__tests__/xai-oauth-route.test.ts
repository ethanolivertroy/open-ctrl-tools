import { afterEach, expect, it, vi } from 'vitest';
import { XAI_OAUTH_CLIENT_ID, XAI_TOKEN_URL } from '../xai-oauth-protocol';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

async function post(body: object) {
  const { POST } = await import('@/pages/api/oauth/xai');
  const request = new Request('https://myctrl.tools/api/oauth/xai', { method: 'POST', body: JSON.stringify(body) });
  return POST({ request } as Parameters<typeof POST>[0]);
}

it('exchanges a web code with the registered callback and uses its issuing client on refresh', async () => {
  vi.stubEnv('PUBLIC_XAI_OAUTH_CLIENT_ID', 'web-client');
  vi.resetModules();
  const upstream = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ access_token: 'access', refresh_token: 'refresh' }));
  vi.stubGlobal('fetch', upstream);
  const verifier = 'a'.repeat(43);
  const response = await post({ action: 'exchange', code: 'code', verifier });
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const { tokens } = await response.json();
  expect(tokens.client).toBe('web');
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe(XAI_TOKEN_URL);
  expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
    grant_type: 'authorization_code', client_id: 'web-client', code: 'code', code_verifier: verifier,
    redirect_uri: 'https://myctrl.tools/api/oauth/xai/callback/',
  });
  await post({ action: 'refresh', refreshToken: tokens.refreshToken, client: tokens.client });
  await post({ action: 'refresh', refreshToken: 'legacy-device-token' });
  expect((upstream.mock.calls[1][1].body as URLSearchParams).get('client_id')).toBe('web-client');
  expect((upstream.mock.calls[2][1].body as URLSearchParams).get('client_id')).toBe(XAI_OAUTH_CLIENT_ID);
});

it('keeps the device client out of web exchanges when there is no registration', async () => {
  vi.stubEnv('PUBLIC_XAI_OAUTH_CLIENT_ID', '');
  vi.resetModules();
  const upstream = vi.fn();
  vi.stubGlobal('fetch', upstream);
  const response = await post({ action: 'exchange', code: 'code', verifier: 'a'.repeat(43) });
  expect(response.status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});
