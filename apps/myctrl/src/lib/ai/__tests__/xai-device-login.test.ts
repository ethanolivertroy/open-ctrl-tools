import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runXaiDeviceLoginFlow } from '../xai-oauth';
import { readPendingXaiLogin, savePendingXaiLogin } from '../xai-pending-login';

const device = {
  deviceCode: 'device-1',
  userCode: 'ABCD-EFGH',
  verificationUri: 'https://accounts.x.ai/verify',
  intervalSeconds: 5,
  expiresInSeconds: 60,
};
const approved = {
  status: 'complete',
  tokens: { accessToken: 'access', refreshToken: 'refresh', expiresAt: 1234 },
};
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('location', new URL('https://myctrl.tools/preferences/'));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('fetch', fetchMock.mockReset().mockResolvedValueOnce(Response.json(device)));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('resumes the same grant and its backoff after a reload', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ status: 'slow_down' }));
  fetchMock.mockResolvedValueOnce(Response.json(approved));
  const controller = new AbortController();
  const first = runXaiDeviceLoginFlow({ onDevice: vi.fn(), signal: controller.signal });
  await vi.advanceTimersByTimeAsync(5000);
  const pending = readPendingXaiLogin()!;
  expect(pending.intervalSeconds).toBe(10);
  controller.abort();
  await expect(first).resolves.toEqual({ status: 'cancelled' });

  const onDevice = vi.fn();
  const resumed = runXaiDeviceLoginFlow({ pending, onDevice, signal: new AbortController().signal });
  expect(onDevice).toHaveBeenCalledWith(expect.objectContaining({ userCode: device.userCode }));
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(9999);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  // Move the clock without firing a throttled background timer.
  vi.setSystemTime(Date.now() + 1);
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pageshow'));
  await expect(resumed).resolves.toEqual(approved);
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { action: 'device' },
    { action: 'poll', deviceCode: device.deviceCode },
    { action: 'poll', deviceCode: device.deviceCode },
  ]);
});

it('finishes with a timeout when the tab wakes after the original expiry', async () => {
  const flow = runXaiDeviceLoginFlow({ onDevice: vi.fn(), signal: new AbortController().signal });
  await vi.advanceTimersByTimeAsync(0);
  vi.setSystemTime(readPendingXaiLogin()!.expiresAt);
  window.dispatchEvent(new Event('pageshow'));
  await expect(flow).resolves.toEqual({ status: 'failed', message: expect.stringContaining('timed out') });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(readPendingXaiLogin()).toBeNull();
});

it('recovers when the browser drops a poll in the background', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Load failed'));
  fetchMock.mockResolvedValueOnce(Response.json(approved));
  const flow = runXaiDeviceLoginFlow({ onDevice: vi.fn(), signal: new AbortController().signal });
  await vi.advanceTimersByTimeAsync(15000);
  await expect(flow).resolves.toEqual(approved);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('only restores the grant on its original page and rejects invalid verification links', async () => {
  const controller = new AbortController();
  const flow = runXaiDeviceLoginFlow({ onDevice: vi.fn(), signal: controller.signal });
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await flow;
  const pending = readPendingXaiLogin()!;
  location.pathname = '/controls/';
  expect(readPendingXaiLogin()).toBeNull();
  location.pathname = '/preferences/';
  expect(readPendingXaiLogin()).toEqual(pending);
  savePendingXaiLogin({ ...pending, verificationUriComplete: 'about:blank' });
  expect(readPendingXaiLogin()).toBeNull();
});
