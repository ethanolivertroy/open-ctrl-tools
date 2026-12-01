import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalStorageCaches,
  FAVORITES_CACHE_KEY,
  hasMyCtrlDatabase,
  NAV_SCOPE_CACHE_KEY,
  PARAM_OVERRIDE_CACHE_KEY,
  readCachedFavorites,
  readCachedNavScope,
  readCachedParamOverride,
  writeCachedFavorites,
  writeCachedNavScope,
  writeCachedParamOverride,
} from '../local-cache';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

describe('storage local-cache', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips favorites, nav scope, and param override through localStorage', () => {
    expect(readCachedFavorites()).toBeNull();
    expect(readCachedNavScope()).toBeNull();
    expect(readCachedParamOverride()).toBeNull();

    writeCachedFavorites(['nist-800-53-r5', 'fedramp-rev5']);
    writeCachedNavScope('family');
    writeCachedParamOverride(true);

    expect(readCachedFavorites()).toEqual(['nist-800-53-r5', 'fedramp-rev5']);
    expect(readCachedNavScope()).toBe('family');
    expect(readCachedParamOverride()).toBe(true);

    clearLocalStorageCaches();
    expect(storage.getItem(FAVORITES_CACHE_KEY)).toBeNull();
    expect(storage.getItem(NAV_SCOPE_CACHE_KEY)).toBeNull();
    expect(storage.getItem(PARAM_OVERRIDE_CACHE_KEY)).toBeNull();
  });

  it('rejects malformed cached values safely', () => {
    storage.setItem(FAVORITES_CACHE_KEY, '{"bad":true}');
    storage.setItem(NAV_SCOPE_CACHE_KEY, 'invalid');
    storage.setItem(PARAM_OVERRIDE_CACHE_KEY, 'maybe');

    expect(readCachedFavorites()).toBeNull();
    expect(readCachedNavScope()).toBeNull();
    expect(readCachedParamOverride()).toBeNull();
  });

  it('detects myctrl IndexedDB existence without opening Dexie', async () => {
    vi.stubGlobal('indexedDB', {
      databases: vi.fn().mockResolvedValue([{ name: 'other-db', version: 1 }]),
    });
    expect(await hasMyCtrlDatabase()).toBe(false);

    vi.stubGlobal('indexedDB', {
      databases: vi.fn().mockResolvedValue([{ name: 'myctrl', version: 4 }]),
    });
    expect(await hasMyCtrlDatabase()).toBe(true);
  });

  it('falls back conservatively to true when indexedDB.databases is unavailable', async () => {
    vi.stubGlobal('indexedDB', {});
    expect(await hasMyCtrlDatabase()).toBe(true);
  });
});
