import { describe, expect, it } from 'vitest';
import { isHostedAiEnabled, resolveCredentialWithHostedGuard } from '../hosted-ai-guard';

describe('hosted AI guard', () => {
  it('enables hosted AI only when ENABLE_HOSTED_AI is explicitly true', () => {
    expect(isHostedAiEnabled(true)).toBe(true);
    expect(isHostedAiEnabled('true')).toBe(true);
    expect(isHostedAiEnabled(undefined)).toBe(false);
    expect(isHostedAiEnabled(false)).toBe(false);
    expect(isHostedAiEnabled('false')).toBe(false);
    expect(isHostedAiEnabled('1')).toBe(false);
    expect(isHostedAiEnabled('')).toBe(false);
  });

  it('always prefers user-supplied BYOK or OAuth credentials over server env vars', () => {
    expect(resolveCredentialWithHostedGuard('  xai-user-key  ', 'xai-server-key', false)).toEqual({
      key: 'xai-user-key',
      isServerManaged: false,
    });
    expect(resolveCredentialWithHostedGuard('oauth-bearer-token', 'xai-server-key', 'true')).toEqual({
      key: 'oauth-bearer-token',
      isServerManaged: false,
    });
  });

  it('blocks server env credentials when hosted AI is disabled or unset', () => {
    expect(resolveCredentialWithHostedGuard(undefined, 'sk-server-key', undefined)).toEqual({
      key: null,
      isServerManaged: false,
    });
    expect(resolveCredentialWithHostedGuard('   ', 'sk-server-key', 'false')).toEqual({
      key: null,
      isServerManaged: false,
    });
  });

  it('allows server env credentials only when ENABLE_HOSTED_AI is true', () => {
    expect(resolveCredentialWithHostedGuard(undefined, '  sk-server-key  ', 'true')).toEqual({
      key: 'sk-server-key',
      isServerManaged: true,
    });
    expect(resolveCredentialWithHostedGuard(undefined, '   ', 'true')).toEqual({
      key: null,
      isServerManaged: false,
    });
  });
});
