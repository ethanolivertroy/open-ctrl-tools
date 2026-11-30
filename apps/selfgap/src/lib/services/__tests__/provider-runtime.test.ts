import { describe, expect, it, vi } from 'vitest';
import { resolveProviderExecution } from '@/lib/services/provider-runtime';
import type { ProviderConfigRecord } from '@/lib/storage-types';

vi.mock('@/lib/storage/provider-store', () => ({
  getProviderConfig: vi.fn(),
  getLegacyStoredApiKey: vi.fn(),
}));

import { getLegacyStoredApiKey, getProviderConfig } from '@/lib/storage/provider-store';

describe('provider runtime', () => {
  it('prefers the configured provider api key over any legacy key', async () => {
    const providerConfig: ProviderConfigRecord = {
      providerId: 'grok',
      apiKey: 'xai-live-key',
      model: 'grok-4-0709',
      isDefault: false,
      updatedAt: Date.now(),
    };
    vi.mocked(getProviderConfig).mockResolvedValueOnce(providerConfig);
    vi.mocked(getLegacyStoredApiKey).mockResolvedValueOnce('sk-ant-legacy');

    const execution = await resolveProviderExecution({
      providerId: 'grok',
      includeApiKey: true,
    });

    expect(execution.apiKey).toBe('xai-live-key');
  });

  it('uses a matching legacy key for the requested provider', async () => {
    vi.mocked(getProviderConfig).mockResolvedValueOnce(null);
    vi.mocked(getLegacyStoredApiKey).mockResolvedValueOnce('sk-ant-legacy');

    const execution = await resolveProviderExecution({
      providerId: 'anthropic',
      includeApiKey: true,
    });

    expect(execution.apiKey).toBe('sk-ant-legacy');
  });

  it('ignores a legacy key when it belongs to a different provider', async () => {
    vi.mocked(getProviderConfig).mockResolvedValueOnce(null);
    vi.mocked(getLegacyStoredApiKey).mockResolvedValueOnce('sk-ant-legacy');

    const execution = await resolveProviderExecution({
      providerId: 'grok',
      includeApiKey: true,
    });

    expect(execution.apiKey).toBeUndefined();
  });
});
