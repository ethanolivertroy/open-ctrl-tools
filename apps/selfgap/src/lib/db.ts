import type { SelfgapDB } from './db-runtime';

export * from './storage-types';

let dbPromise: Promise<SelfgapDB> | null = null;

export async function getDb(): Promise<SelfgapDB> {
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
