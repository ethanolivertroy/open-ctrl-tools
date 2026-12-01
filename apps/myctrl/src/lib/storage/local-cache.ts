const MYCTRL_DB_NAME = 'myctrl';

export const FAVORITES_CACHE_KEY = 'myctrl-cache-favorites';
export const NAV_SCOPE_CACHE_KEY = 'myctrl-cache-nav-scope';
export const PARAM_OVERRIDE_CACHE_KEY = 'myctrl-cache-param-override';

/**
 * Check whether the IndexedDB `myctrl` database already exists in this browser
 * without loading Dexie (`db-runtime.js`).
 *
 * Returns `true` conservatively when `indexedDB.databases()` is unavailable
 * (e.g. Firefox) so callers fall back to opening IndexedDB once and populating
 * the lightweight localStorage cache.
 */
export async function hasMyCtrlDatabase(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return false;
  }
  if (typeof indexedDB.databases !== 'function') {
    return true;
  }
  try {
    const databases = await indexedDB.databases();
    return databases.some((db) => db.name === MYCTRL_DB_NAME);
  } catch {
    return true;
  }
}

export function readCachedFavorites(): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FAVORITES_CACHE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedFavorites(keys: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(FAVORITES_CACHE_KEY, JSON.stringify(keys));
  } catch {
    // Ignore private browsing / storage quota errors.
  }
}

export function readCachedNavScope(): 'all' | 'family' | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(NAV_SCOPE_CACHE_KEY);
    if (raw === 'all' || raw === 'family') return raw;
    return null;
  } catch {
    return null;
  }
}

export function writeCachedNavScope(scope: 'all' | 'family'): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(NAV_SCOPE_CACHE_KEY, scope);
  } catch {
    // Ignore storage errors.
  }
}

export function readCachedParamOverride(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PARAM_OVERRIDE_CACHE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function writeCachedParamOverride(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PARAM_OVERRIDE_CACHE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors.
  }
}

export function clearLocalStorageCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(FAVORITES_CACHE_KEY);
    localStorage.removeItem(NAV_SCOPE_CACHE_KEY);
    localStorage.removeItem(PARAM_OVERRIDE_CACHE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
