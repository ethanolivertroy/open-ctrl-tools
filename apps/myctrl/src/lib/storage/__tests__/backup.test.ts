import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_BACKUP_TABLES,
  BACKUP_TABLE_LABELS,
  countStoredAssessments,
  exportAssessmentBackup,
  exportBackupTables,
  importBackupPayload,
  type BackupDbLike,
} from '@/lib/storage/backup';

function createFakeBackupDb(initial: Record<string, unknown[]> = {}): {
  db: BackupDbLike;
  tables: Record<string, unknown[]>;
} {
  const tables: Record<string, unknown[]> = {
    favorites: [],
    controlNotes: [],
    recentlyViewed: [],
    savedViews: [],
    filterPresets: [],
    settings: [],
    whiteboards: [],
    whiteboardSnapshots: [],
    projects: [],
    assessments: [],
    controlStatuses: [],
    assessmentCryptoModules: [],
    providerConfigs: [],
    ...initial,
  };

  return {
    tables,
    db: {
      table(name: string) {
        return {
          async count() {
            return (tables[name] ?? []).length;
          },
          async toArray() {
            return structuredClone(tables[name] ?? []);
          },
          async bulkPut(records: unknown[]) {
            tables[name] = [...(tables[name] ?? []), ...structuredClone(records)];
          },
        };
      },
    },
  };
}

describe('browser backup and restore', () => {
  it('includes projects and assessment tables while excluding providerConfigs', () => {
    expect(Object.keys(BACKUP_TABLE_LABELS)).toEqual(
      expect.arrayContaining([
        'favorites',
        'controlNotes',
        'recentlyViewed',
        'savedViews',
        'filterPresets',
        'settings',
        'whiteboards',
        'whiteboardSnapshots',
        'projects',
        'assessments',
        'controlStatuses',
        'assessmentCryptoModules',
      ]),
    );
    expect(Object.hasOwn(BACKUP_TABLE_LABELS, 'providerConfigs')).toBe(false);
  });

  it('exports all project and assessment records and respects includeApiKey', async () => {
    const { db } = createFakeBackupDb({
      settings: [
        { key: 'theme', value: 'latte' },
        { key: 'api-key', value: 'sk-secret-value' },
      ],
      projects: [{ id: 'proj-1', name: 'Prod', createdAt: 1, updatedAt: 1 }],
      assessments: [{ id: 'assess-1', projectId: 'proj-1', name: 'FedRAMP High', targetFrameworks: ['fedramp-rev5'], createdAt: 1, updatedAt: 1 }],
      controlStatuses: [{ id: 'assess-1:fedramp-rev5:AC-1', assessmentId: 'assess-1', frameworkId: 'fedramp-rev5', controlId: 'AC-1', status: 'implemented', updatedAt: 1 }],
      assessmentCryptoModules: [{ id: 'assess-1:5203', assessmentId: 'assess-1', moduleId: '5203' }],
      providerConfigs: [{ providerId: 'openai', apiKey: 'sk-should-not-export' }],
    });

    const redactedExport = await exportBackupTables(db, { includeApiKey: false });
    expect(redactedExport.settings).toEqual([{ key: 'theme', value: 'latte' }]);
    expect(redactedExport.projects).toHaveLength(1);
    expect(redactedExport.assessments).toHaveLength(1);
    expect(redactedExport.controlStatuses).toHaveLength(1);
    expect(redactedExport.assessmentCryptoModules).toHaveLength(1);
    expect(redactedExport.providerConfigs).toBeUndefined();

    const withKeyExport = await exportBackupTables(db, { includeApiKey: true });
    expect(withKeyExport.settings).toHaveLength(2);
  });

  it('restores project and assessment tables and ignores non-allowlisted or prototype keys', async () => {
    const { db, tables } = createFakeBackupDb();
    const rawJson = JSON.stringify({
      version: 2,
      exportedAt: '2026-11-27T00:00:00Z',
      data: {
        projects: [{ id: 'proj-1', name: 'Prod' }],
        assessments: [{ id: 'assess-1', projectId: 'proj-1', name: 'Baseline' }],
        controlStatuses: [{ id: 'assess-1:fedramp-rev5:AC-1', status: 'implemented' }],
        assessmentCryptoModules: [{ id: 'assess-1:5203', moduleId: '5203' }],
        providerConfigs: [{ providerId: 'openai', apiKey: 'injected' }],
        constructor: [{ bad: true }],
        toString: [{ bad: true }],
        __proto__: [{ bad: true }],
      },
    });

    const status = await importBackupPayload(db, JSON.parse(rawJson));
    expect(status).toBe('v2');
    expect(tables.projects).toEqual([{ id: 'proj-1', name: 'Prod' }]);
    expect(tables.assessments).toEqual([{ id: 'assess-1', projectId: 'proj-1', name: 'Baseline' }]);
    expect(tables.controlStatuses).toEqual([{ id: 'assess-1:fedramp-rev5:AC-1', status: 'implemented' }]);
    expect(tables.assessmentCryptoModules).toEqual([{ id: 'assess-1:5203', moduleId: '5203' }]);
    expect(tables.providerConfigs).toEqual([]);

    expect(await importBackupPayload(db, { version: 1, data: {} })).toBe('v1');
    expect(await importBackupPayload(db, { version: 99 })).toBe('invalid');
    expect(await importBackupPayload(db, null)).toBe('invalid');
  });
});

describe('assessment handoff backup for selfgap', () => {
  const seeded = {
    favorites: [{ id: 'fav-1' }],
    settings: [
      { key: 'theme', value: 'mocha' },
      { key: 'api-key', value: 'sk-secret-value' },
    ],
    projects: [{ id: '_default-project', name: 'General' }],
    assessments: [{ id: 'assess-1', projectId: '_default-project', name: 'FedRAMP Moderate' }],
    controlStatuses: [{ id: 'assess-1:fedramp-rev5:AC-1', assessmentId: 'assess-1', status: 'implemented' }],
    assessmentCryptoModules: [{ id: 'assess-1:5203', assessmentId: 'assess-1', moduleId: '5203' }],
    providerConfigs: [{ providerId: 'openai', apiKey: 'sk-should-not-export' }],
  };

  it('exports only the assessment workspace tables as a version 2 backup', async () => {
    const { db } = createFakeBackupDb(seeded);
    const backup = await exportAssessmentBackup(db, new Date('2026-11-30T00:00:00Z'));

    expect(backup.version).toBe(2);
    expect(backup.source).toBe('myctrl.tools');
    expect(backup.exportedAt).toBe('2026-11-30T00:00:00.000Z');
    expect(Object.keys(backup.data).sort()).toEqual([...ASSESSMENT_BACKUP_TABLES].sort());
    expect(backup.data.projects).toEqual(seeded.projects);
    expect(backup.data.assessments).toEqual(seeded.assessments);
    expect(backup.data.controlStatuses).toEqual(seeded.controlStatuses);
    expect(backup.data.assessmentCryptoModules).toEqual(seeded.assessmentCryptoModules);
    // Nothing outside the assessment workspace leaves the browser, least of all keys.
    expect(JSON.stringify(backup)).not.toContain('sk-');
  });

  it('round-trips through the shared version 2 restore path', async () => {
    const { db } = createFakeBackupDb(seeded);
    const backup = await exportAssessmentBackup(db);

    const { db: target, tables } = createFakeBackupDb();
    expect(await importBackupPayload(target, JSON.parse(JSON.stringify(backup)))).toBe('v2');
    expect(tables.assessments).toEqual(seeded.assessments);
    expect(tables.controlStatuses).toEqual(seeded.controlStatuses);
    expect(tables.projects).toEqual(seeded.projects);
    expect(tables.favorites).toEqual([]);
    expect(tables.settings).toEqual([]);
  });

  it('treats an unreadable table as empty instead of failing the export', async () => {
    const { db } = createFakeBackupDb(seeded);
    const flaky: BackupDbLike = {
      table(name: string) {
        if (name === 'assessmentCryptoModules') {
          return {
            count: async () => { throw new Error('no such table'); },
            toArray: async () => { throw new Error('no such table'); },
            bulkPut: async () => undefined,
          };
        }
        return db.table(name);
      },
    };

    const backup = await exportAssessmentBackup(flaky);
    expect(backup.data.assessmentCryptoModules).toEqual([]);
    expect(backup.data.assessments).toHaveLength(1);
  });

  it('counts stored assessments and reports zero when the table is unavailable', async () => {
    const { db } = createFakeBackupDb(seeded);
    expect(await countStoredAssessments(db)).toBe(1);
    expect(await countStoredAssessments({
      table: () => ({
        count: async () => { throw new Error('blocked'); },
        toArray: async () => [],
        bulkPut: async () => undefined,
      }),
    })).toBe(0);
  });
});
