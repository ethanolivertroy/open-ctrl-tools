import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getEnabledProviders } from '@/lib/storage/provider-store';
import { getVoiceAvailability } from '../session-manager';

vi.mock('@/lib/storage/provider-store', () => ({
  getEnabledProviders: vi.fn(async () => []), migrateApiKeyToProviderConfig: vi.fn(),
}));
vi.mock('../voice-tools', () => ({ VOICE_TOOL_DESCRIPTORS: [], executeVoiceTool: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal('window', { isSecureContext: true, SpeechRecognition: class {}, speechSynthesis: {} });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });
  vi.stubGlobal('RTCPeerConnection', class {});
  vi.stubGlobal('AudioContext', class {});
  vi.stubGlobal('WebSocket', class {});
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ providers: [] })));
  vi.mocked(getEnabledProviders).mockResolvedValue([]);
});
afterEach(() => vi.unstubAllGlobals());

it('shows setup before starting a browser-only session without a chat provider', async () => {
  const state = await getVoiceAvailability(new AbortController().signal);
  expect(state.ready.size).toBe(0);
  expect(state.supported.has('browser')).toBe(true);
  expect(state.textProvider).toBeUndefined();
});

it('can use a server-managed provider without a saved local key', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ providers: ['gemini'] })));
  const state = await getVoiceAvailability(new AbortController().signal);
  expect(state.preferred).toBe('gemini');
  expect([...state.ready]).toEqual(['gemini', 'browser']);
  expect(state.textProvider).toBe('gemini');
});

it('preserves configured local text engines when server discovery is offline', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  vi.mocked(getEnabledProviders).mockResolvedValue([{
    providerId: 'ollama', isDefault: true, updatedAt: Date.now(),
  } as Awaited<ReturnType<typeof getEnabledProviders>>[number]]);
  const state = await getVoiceAvailability(new AbortController().signal);
  expect(state.preferred).toBe('browser');
  expect(state.textProvider).toBe('ollama');
});
