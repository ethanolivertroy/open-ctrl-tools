import { describe, expect, it } from 'vitest';

import {
  GenerationRequestSchema,
  resolveRequestApiKey,
} from '../generate';

describe('generation endpoint security', () => {
  it('does not accept caller-controlled provider base URLs', () => {
    const parsed = GenerationRequestSchema.parse({
      prompt: 'Summarize this control',
      provider: 'openrouter',
      baseUrl: 'https://attacker.example/v1',
    });

    expect(parsed).not.toHaveProperty('baseUrl');
  });

  it('requires a request-scoped BYOK key', () => {
    expect(resolveRequestApiKey(undefined)).toBeNull();
    expect(resolveRequestApiKey('')).toBeNull();
    expect(resolveRequestApiKey('request-key')).toBe('request-key');
  });
});
