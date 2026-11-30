export const MIGRATED_KEY = 'myctrl-dexie-migrated';

export const LEGACY_KEYS = [
  'myctrl-favorite-frameworks',
  'myctrl-control-notes',
  'myctrl-recently-viewed',
  'myctrl-saved-views',
  'myctrl-filter-presets',
  'myctrl-nav-scope',
  'myctrl-ai-data-preference',
  'myctrl-anthropic-api-key',
] as const;

let initPromise: Promise<void> | null = null;

export function hasLegacyLocalStorageKeys(): boolean {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return false;
    return LEGACY_KEYS.some((key) => localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

export function initClientStorage(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }

  if (!initPromise) {
    initPromise = (async () => {
      try {
        if (!hasLegacyLocalStorageKeys()) {
          try {
            if (!localStorage.getItem(MIGRATED_KEY)) {
              localStorage.setItem(MIGRATED_KEY, '1');
            }
          } catch {
            // Ignore private browsing / storage quota errors.
          }
          return;
        }
        const [{ migrateFromLocalStorage }, { clearLocalStorageCaches }] = await Promise.all([
          import('./storage/local-storage-migration'),
          import('./storage/local-cache'),
        ]);
        await migrateFromLocalStorage();
        clearLocalStorageCaches();
      } catch (error) {
        initPromise = null;
        console.error('Client storage initialization failed:', error);
      }
    })();
  }

  return initPromise;
}
