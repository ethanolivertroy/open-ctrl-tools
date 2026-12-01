import {
  getDb,
  type FavoriteFramework,
} from '../db';
import type { MyCtrlDB } from '../db-runtime';
import {
  hasMyCtrlDatabase,
  readCachedFavorites,
  writeCachedFavorites,
} from './local-cache';

async function openDb(): Promise<MyCtrlDB> {
  return getDb();
}

export async function getFavoriteFrameworks(): Promise<FavoriteFramework[]> {
  if (typeof window === 'undefined') return [];
  try {
    const cached = readCachedFavorites();
    if (cached && cached.length === 0) return [];
    if (cached === null && !(await hasMyCtrlDatabase())) {
      writeCachedFavorites([]);
      return [];
    }
    const db = await openDb();
    const list = await db.favorites.toArray();
    writeCachedFavorites(list.map((item) => item.frameworkId));
    return list;
  } catch {
    return [];
  }
}

export async function readFavoriteKeys(): Promise<string[]> {
  const cached = readCachedFavorites();
  if (cached !== null) return cached;
  if (!(await hasMyCtrlDatabase())) {
    writeCachedFavorites([]);
    return [];
  }
  const db = await openDb();
  const keys = await db.favorites.toCollection().primaryKeys();
  writeCachedFavorites(keys);
  return keys;
}

export function getFavorites(): Promise<string[]> {
  return readFavoriteKeys().catch(() => []);
}

export async function toggleFavorite(frameworkId: string): Promise<boolean> {
  const db = await openDb();
  const result = await db.transaction('rw', db.favorites, async () => {
    const existing = await db.favorites.get(frameworkId);
    if (existing) {
      await db.favorites.delete(frameworkId);
      return false;
    }

    await db.favorites.add({ frameworkId, notes: '', addedAt: Date.now() });
    return true;
  });
  const keys = await db.favorites.toCollection().primaryKeys();
  writeCachedFavorites(keys);
  return result;
}

export async function isFavorite(frameworkId: string): Promise<boolean> {
  const cached = readCachedFavorites();
  if (cached !== null) return cached.includes(frameworkId);
  if (!(await hasMyCtrlDatabase())) {
    writeCachedFavorites([]);
    return false;
  }
  const db = await openDb();
  const existing = await db.favorites.get(frameworkId);
  return !!existing;
}

export async function updateFavoriteNotes(frameworkId: string, notes: string): Promise<void> {
  const db = await openDb();
  await db.favorites.update(frameworkId, { notes });
}

export async function getFavoriteNotes(frameworkId: string): Promise<string> {
  const db = await openDb();
  const fav = await db.favorites.get(frameworkId);
  return fav?.notes || '';
}
