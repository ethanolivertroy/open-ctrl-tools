import {
  DEFAULT_PROJECT_ID,
  getDb,
  type ControlNote,
  type FavoriteFramework,
  type FilterPreset,
  type RecentlyViewed,
  type SavedView,
} from '../db';
import type { MyCtrlDB } from '../db-runtime';
import { LEGACY_KEYS, MIGRATED_KEY } from '../client-storage-init';

async function openDb(): Promise<MyCtrlDB> {
  return getDb();
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function migrateFromLocalStorage(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return;
  } catch {
    return;
  }

  const db = await openDb();
  const favoritesRaw = localStorage.getItem('myctrl-favorite-frameworks');
  const notesRaw = localStorage.getItem('myctrl-control-notes');
  const recentRaw = localStorage.getItem('myctrl-recently-viewed');
  const viewsRaw = localStorage.getItem('myctrl-saved-views');
  const presetsRaw = localStorage.getItem('myctrl-filter-presets');
  const navScope = localStorage.getItem('myctrl-nav-scope');
  const aiPref = localStorage.getItem('myctrl-ai-data-preference');
  const apiKey = localStorage.getItem('myctrl-anthropic-api-key');

  await db.transaction(
    'rw',
    [db.favorites, db.controlNotes, db.recentlyViewed, db.savedViews, db.filterPresets, db.settings],
    async () => {
      const parsedFavorites = safeParseJson<unknown>(favoritesRaw);
      if (Array.isArray(parsedFavorites)) {
        let favorites: FavoriteFramework[];
        if (parsedFavorites.length > 0 && typeof parsedFavorites[0] === 'string') {
          favorites = (parsedFavorites as string[]).map((id) => ({
            frameworkId: id,
            notes: '',
            addedAt: Date.now(),
          }));
        } else {
          favorites = parsedFavorites as FavoriteFramework[];
        }
        const validFavorites = favorites.filter((f: any) => f && typeof f.frameworkId === 'string');
        if (validFavorites.length > 0) await db.favorites.bulkPut(validFavorites);
      }

      const notesMap = safeParseJson<
        Record<string, Omit<ControlNote, 'projectId'> & Partial<Pick<ControlNote, 'projectId'>>>
      >(notesRaw);
      if (notesMap && typeof notesMap === 'object' && !Array.isArray(notesMap)) {
        const entries = Object.entries(notesMap)
          .filter(([key, note]: any) => key && note && typeof note === 'object')
          .map(([key, note]) => ({
            id: key,
            projectId: note.projectId || DEFAULT_PROJECT_ID,
            ...note,
          }));
        if (entries.length > 0) {
          await db.controlNotes.bulkPut(entries);
        }
      }

      const recentItems = safeParseJson<RecentlyViewed[]>(recentRaw);
      if (Array.isArray(recentItems)) {
        const validItems = recentItems.filter((item: any) => item && typeof item.href === 'string');
        if (validItems.length > 0) {
          await db.recentlyViewed.bulkPut(validItems);
        }
      }

      const views = safeParseJson<SavedView[]>(viewsRaw);
      if (Array.isArray(views)) {
        const validViews = views
          .filter((v: any) => v && typeof v.id === 'string')
          .map((view) => ({
            ...view,
            projectId: view.projectId || DEFAULT_PROJECT_ID,
          }));
        if (validViews.length > 0) {
          await db.savedViews.bulkPut(validViews);
        }
      }

      const presets = safeParseJson<FilterPreset[]>(presetsRaw);
      if (Array.isArray(presets)) {
        const validPresets = presets.filter((p: any) => p && typeof p.id === 'string');
        if (validPresets.length > 0) {
          await db.filterPresets.bulkPut(validPresets);
        }
      }

      if (navScope) {
        await db.settings.put({ key: 'nav-scope', value: navScope });
      }

      if (aiPref) {
        await db.settings.put({ key: 'ai-data-pref', value: aiPref });
      }

      if (apiKey) {
        await db.settings.put({ key: 'api-key', value: apiKey });
      }
    },
  );

  try {
    localStorage.setItem(MIGRATED_KEY, '1');
    for (const key of LEGACY_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup errors after transaction commit.
  }
}
