import type { MyCtrlDB } from './db-runtime';
import { clearLocalStorageCaches } from './storage/local-cache';

export * from './storage-types';

let dbPromise: Promise<MyCtrlDB> | null = null;

export async function getDb(): Promise<MyCtrlDB> {
  if (typeof window === 'undefined') {
    throw new Error('getDb() can only be called in the browser.');
  }

  if (!dbPromise) {
    dbPromise = import('./db-runtime')
      .then(({ db }) => db)
      .catch(error => {
        dbPromise = null;
        throw error;
      });
  }

  return dbPromise;
}

/** Delete and reopen the IndexedDB database safely, clearing cached handles if needed. */
export async function resetDb(): Promise<void> {
  clearLocalStorageCaches();
  const db = await getDb();
  try {
    await db.delete();
    await db.open();
  } catch (error) {
    dbPromise = null;
    throw error;
  }
}
