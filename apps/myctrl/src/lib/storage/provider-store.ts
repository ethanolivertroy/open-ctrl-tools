import { getDb, type ProviderConfigRecord } from '../db';
import {
  detectProviderFromKey,
  isSupportedProviderId,
  PROVIDERS,
  type ProviderId,
} from '../ai/providers';
import type { MyCtrlDB } from '../db-runtime';

export const PROVIDER_CONFIG_CHANGED_EVENT = 'myctrl:provider-config-changed';

function notifyProviderConfigChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROVIDER_CONFIG_CHANGED_EVENT));
  }
}

async function openDb(): Promise<MyCtrlDB> {
  return getDb();
}

type RawProviderConfigRecord = Omit<ProviderConfigRecord, 'providerId'> & {
  providerId: string;
};

function isSupportedProviderConfig(config: RawProviderConfigRecord): config is ProviderConfigRecord {
  return isSupportedProviderId(config.providerId);
}

async function loadSupportedProviderConfigs(db: MyCtrlDB): Promise<ProviderConfigRecord[]> {
  const configs = await db.providerConfigs.toArray() as RawProviderConfigRecord[];
  const supported = configs.filter(isSupportedProviderConfig);
  const unsupported = configs.filter(config => !isSupportedProviderConfig(config));

  if (unsupported.length > 0) {
    await db.transaction('rw', db.providerConfigs, async () => {
      await Promise.all(unsupported.map(config => db.providerConfigs.delete(config.providerId)));
    });
    notifyProviderConfigChanged();
  }

  return supported;
}

// === API Key Storage (BYOK) — Legacy single-key interface ===
// These functions are kept for backwards compatibility.
// New code should use the provider config functions below.

export async function getStoredApiKey(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const db = await openDb();
    const defaultProvider = await getDefaultProvider();
    if (defaultProvider) {
      const config = await getProviderConfig(defaultProvider);
      if (config?.apiKey) return config.apiKey;
    }

    const setting = await db.settings.get('api-key');
    return setting?.value || null;
  } catch {
    return null;
  }
}

export async function getLegacyStoredApiKey(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const db = await openDb();
    const setting = await db.settings.get('api-key');
    return setting?.value || null;
  } catch {
    return null;
  }
}

export async function setStoredApiKey(key: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  await db.settings.put({ key: 'api-key', value: key });
  notifyProviderConfigChanged();
}

export async function clearStoredApiKey(): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  await db.settings.delete('api-key');
  notifyProviderConfigChanged();
}

export async function hasStoredApiKey(): Promise<boolean> {
  return (await getStoredApiKey()) !== null;
}

// === Provider Config Storage (Multi-Provider) ===

export async function getProviderConfig(providerId: ProviderId): Promise<ProviderConfigRecord | null> {
  if (typeof window === 'undefined') return null;
  try {
    const db = await openDb();
    const config = await db.providerConfigs.get(providerId);
    return config || null;
  } catch {
    return null;
  }
}

export async function setProviderConfig(config: Omit<ProviderConfigRecord, 'updatedAt'>): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  await db.transaction('rw', db.providerConfigs, async () => {
    const all = await db.providerConfigs.toArray();
    const hasOtherDefault = all.some(
      (item) => item.providerId !== config.providerId && item.isDefault,
    );
    const shouldBeDefault = config.isDefault || !hasOtherDefault;

    if (shouldBeDefault) {
      for (const item of all) {
        if (item.isDefault && item.providerId !== config.providerId) {
          await db.providerConfigs.update(item.providerId, { isDefault: false });
        }
      }
    }

    await db.providerConfigs.put({
      ...config,
      isDefault: shouldBeDefault,
      updatedAt: Date.now(),
    });
  });
  notifyProviderConfigChanged();
}

export async function deleteProviderConfig(providerId: ProviderId): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  await db.transaction('rw', db.providerConfigs, async () => {
    const existing = await db.providerConfigs.get(providerId);
    await db.providerConfigs.delete(providerId);
    if (existing?.isDefault) {
      const remaining = (await db.providerConfigs.toArray() as RawProviderConfigRecord[]).filter(
        isSupportedProviderConfig,
      );
      if (remaining.length > 0 && !remaining.some((item) => item.isDefault)) {
        await db.providerConfigs.update(remaining[0].providerId, { isDefault: true });
      }
    }
  });
  notifyProviderConfigChanged();
}

export async function getEnabledProviders(): Promise<ProviderConfigRecord[]> {
  if (typeof window === 'undefined') return [];
  try {
    const db = await openDb();
    return await loadSupportedProviderConfigs(db);
  } catch {
    return [];
  }
}

export async function getDefaultProvider(): Promise<ProviderId | null> {
  if (typeof window === 'undefined') return null;
  try {
    const db = await openDb();
    const configs = await loadSupportedProviderConfigs(db);
    const defaultConfig = configs.find(config => config.isDefault);
    if (defaultConfig) return defaultConfig.providerId;
    if (configs.length > 0) return configs[0].providerId;
    return null;
  } catch {
    return null;
  }
}

export async function setDefaultProvider(providerId: ProviderId): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  let updated = false;
  await db.transaction('rw', db.providerConfigs, async () => {
    const target = await db.providerConfigs.get(providerId);
    if (!target) return;

    const all = await db.providerConfigs.toArray();
    for (const config of all) {
      if (config.isDefault && config.providerId !== providerId) {
        await db.providerConfigs.update(config.providerId, { isDefault: false });
      }
    }

    await db.providerConfigs.update(providerId, { isDefault: true });
    updated = true;
  });
  if (updated) {
    notifyProviderConfigChanged();
  }
}

export async function hasAnyProvider(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const db = await openDb();
    const configs = await loadSupportedProviderConfigs(db);
    if (configs.length > 0) return true;

    const legacyKey = await db.settings.get('api-key');
    return !!legacyKey?.value;
  } catch {
    return false;
  }
}

let migrationPromise: Promise<void> | null = null;

/**
 * Migrate legacy single API key to the new provider config system.
 * Single-flight and transactional so concurrent mounts cannot race.
 */
export async function migrateApiKeyToProviderConfig(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!migrationPromise) {
    migrationPromise = (async () => {
      try {
        const db = await openDb();
        let migratedRecord = false;
        await db.transaction('rw', [db.settings, db.providerConfigs], async () => {
          const migrated = await db.settings.get('provider-config-migrated');
          if (migrated) return;

          const legacyKey = await db.settings.get('api-key');
          if (legacyKey?.value) {
            const detectedProvider = detectProviderFromKey(legacyKey.value) || 'anthropic';
            const existing = await db.providerConfigs.get(detectedProvider);
            if (!existing) {
              const providerInfo = PROVIDERS[detectedProvider];
              const all = await db.providerConfigs.toArray();
              const hasDefault = all.some((item) => item.isDefault);
              await db.providerConfigs.put({
                providerId: detectedProvider,
                apiKey: legacyKey.value,
                model: providerInfo.defaultModel,
                isDefault: !hasDefault,
                updatedAt: Date.now(),
              });
              migratedRecord = true;
            }
            // Clear the legacy key after migration so removing all providers doesn't leave a zombie key.
            await db.settings.delete('api-key');
          }

          await db.settings.put({ key: 'provider-config-migrated', value: 'true' });
        });
        if (migratedRecord) {
          notifyProviderConfigChanged();
        }
      } catch (error) {
        console.error('Provider config migration failed:', error);
      } finally {
        migrationPromise = null;
      }
    })();
  }
  return migrationPromise;
}
