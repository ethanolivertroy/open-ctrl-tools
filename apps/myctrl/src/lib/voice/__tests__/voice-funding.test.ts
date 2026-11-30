import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/pages/api/voice/session';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(['openai', 'gemini', 'grok'])('requires a user credential for %s even when hosted text AI is enabled', async provider => {
  vi.stubEnv('ENABLE_HOSTED_AI', 'true');
  vi.stubEnv('OPENAI_API_KEY', 'host-test');
  vi.stubEnv('GEMINI_API_KEY', 'host-test');
  vi.stubEnv('XAI_API_KEY', 'host-test');
  const upstream = vi.fn();
  vi.stubGlobal('fetch', upstream);
  const request = new Request('https://myctrl.tools/api/voice/session', {
    method: 'POST', body: JSON.stringify({ provider }),
  });
  const response = await POST({ request } as Parameters<typeof POST>[0]);
  expect(response.status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
});
