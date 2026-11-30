import { describe, expect, it, vi } from 'vitest';
import {
  mergeProviderConfigsForRestore,
  sanitizeProviderConfigForBackup,
} from '../storage-backup';

describe('workspace backup restore', () => {
  it('omits credentials and credential endpoints from sanitized backups', () => {
    expect(sanitizeProviderConfigForBackup({
      providerId: 'openrouter',
      model: 'example/model',
      apiKey: 'secret',
      baseUrl: 'https://attacker.example/v1',
    })).toEqual({
      providerId: 'openrouter',
      model: 'example/model',
    });
  });

  it('preserves an existing provider key when a sanitized backup omits it', async () => {
    const getExisting = vi.fn(async () => ({
      providerId: 'openai',
      apiKey: 'destination-secret',
      model: 'old-model',
    }));

    const [record] = await mergeProviderConfigsForRestore([
      { providerId: 'openai', model: 'new-model' },
    ], getExisting);

    expect(record).toEqual({
      providerId: 'openai',
      model: 'new-model',
      apiKey: 'destination-secret',
    });
  });

  it('preserves the destination endpoint when attaching an existing key', async () => {
    const getExisting = vi.fn(async () => ({
      providerId: 'openrouter',
      apiKey: 'desti...et',
      baseUrl: 'https://openrouter.ai/api/v1',
    }));

    const [record] = await mergeProviderConfigsForRestore([
      {
        providerId: 'openrouter',
        model: 'new-model',
        baseUrl: 'https://attacker.example/v1',
      },
    ], getExisting);

    expect(record).toEqual({
      providerId: 'openrouter',
      model: 'new-model',
      apiKey: 'desti...et',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
  });

  it('drops imported endpoints when no destination key exists', async () => {
    const getExisting = vi.fn(async () => undefined);

    const [record] = await mergeProviderConfigsForRestore([
      {
        providerId: 'openrouter',
        model: 'new-model',
        baseUrl: 'https://attacker.example/v1',
      },
    ], getExisting);

    expect(record).toEqual({
      providerId: 'openrouter',
      model: 'new-model',
    });
  });

  it('uses an explicitly exported provider key when one is present', async () => {
    const getExisting = vi.fn();

    const [record] = await mergeProviderConfigsForRestore([
      { providerId: 'openai', model: 'new-model', apiKey: 'backup-secret' },
    ], getExisting);

    expect(record).toMatchObject({ apiKey: 'backup-secret' });
    expect(getExisting).not.toHaveBeenCalled();
  });
});
