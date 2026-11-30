import { clearLocalStorageCaches } from './local-cache';

export interface BackupTableHandle {
  count(): Promise<number>;
  toArray(): Promise<unknown[]>;
  bulkPut(records: unknown[]): Promise<unknown>;
}

export interface BackupDbLike {
  table(name: string): BackupTableHandle;
  transaction?: (
    mode: 'rw',
    tables: any[],
    scope: () => Promise<unknown>,
  ) => Promise<unknown>;
}

export const BACKUP_TABLE_LABELS: Record<string, string> = {
  favorites: 'Favorites',
  controlNotes: 'Control Notes',
  recentlyViewed: 'Recently Viewed',
  savedViews: 'Saved Views',
  filterPresets: 'Filter Presets',
  settings: 'Settings',
  whiteboards: 'Whiteboards',
  whiteboardSnapshots: 'Whiteboard Data',
  projects: 'Projects',
  assessments: 'Assessments',
  controlStatuses: 'Control Statuses',
  assessmentCryptoModules: 'Crypto Modules',
};

export type BackupImportStatus = 'v2' | 'v1' | 'invalid';

/** Export allowlisted IndexedDB tables for JSON backup, stripping the API key unless requested. */
export async function exportBackupTables(
  db: BackupDbLike,
  options: { includeApiKey: boolean },
): Promise<Record<string, unknown[]>> {
  const data: Record<string, unknown[]> = {};
  for (const name of Object.keys(BACKUP_TABLE_LABELS)) {
    if (name === 'settings' && !options.includeApiKey) {
      try {
        const all = await db.table(name).toArray() as Array<{ key?: unknown }>;
        data[name] = all.filter(setting => setting.key !== 'api-key');
      } catch {
        // skip unreadable table
      }
      continue;
    }
    try {
      data[name] = await db.table(name).toArray();
    } catch {
      // skip unreadable table
    }
  }
  return data;
}

/** Validate a parsed backup payload and restore allowlisted v2 tables into IndexedDB. */
export async function importBackupPayload(
  db: BackupDbLike,
  parsed: unknown,
): Promise<BackupImportStatus> {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'invalid';
  }
  const candidate = parsed as { version?: unknown; data?: unknown };
  if (candidate.version === 2 && candidate.data && typeof candidate.data === 'object' && !Array.isArray(candidate.data)) {
    const entries = Object.entries(candidate.data as Record<string, unknown>).filter(
      (entry): entry is [string, unknown[]] =>
        Object.hasOwn(BACKUP_TABLE_LABELS, entry[0]) && Array.isArray(entry[1]),
    );
    const applyRestore = async () => {
      for (const [tableName, records] of entries) {
        await db.table(tableName).bulkPut(records);
      }
    };

    if (entries.length > 0 && typeof db.transaction === 'function') {
      const tables = entries.map(([tableName]) => db.table(tableName));
      await db.transaction('rw', tables, applyRestore);
    } else {
      await applyRestore();
    }
    clearLocalStorageCaches();
    return 'v2';
  }
  if (candidate.version === 1 && candidate.data) {
    return 'v1';
  }
  return 'invalid';
}

/**
 * Tables the earlier /assess workbench saved assessments in. The demo that
 * replaced it does not use them, but data already in a browser stays put.
 * selfgap (`apps/selfgap`) uses the same table names and record shapes, so a
 * backup limited to these restores there without touching its other settings.
 */
export const ASSESSMENT_BACKUP_TABLES = [
  'projects',
  'assessments',
  'controlStatuses',
  'assessmentCryptoModules',
] as const;

export interface AssessmentBackupFile {
  version: 2;
  exportedAt: string;
  source: 'myctrl.tools';
  data: Record<string, unknown[]>;
}

/** Count locally stored assessments without loading their records. */
export async function countStoredAssessments(db: BackupDbLike): Promise<number> {
  try {
    return await db.table('assessments').count();
  } catch {
    return 0;
  }
}

/**
 * Build a version 2 backup holding only the assessment workspace, so
 * assessments saved by the earlier workbench can move to selfgap (restore
 * there via Preferences -> Storage). Projects are included because every
 * assessment references one.
 */
export async function exportAssessmentBackup(
  db: BackupDbLike,
  now: Date = new Date(),
): Promise<AssessmentBackupFile> {
  const data: Record<string, unknown[]> = {};
  for (const name of ASSESSMENT_BACKUP_TABLES) {
    try {
      data[name] = await db.table(name).toArray();
    } catch {
      // A table missing from an older local schema just has nothing to move.
      data[name] = [];
    }
  }
  return {
    version: 2,
    exportedAt: now.toISOString(),
    source: 'myctrl.tools',
    data,
  };
}
