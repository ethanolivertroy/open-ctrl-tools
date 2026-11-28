import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Assessment,
  ControlStatus,
  Project,
} from '@/lib/db';

type TableMap<T extends { id: string }> = Map<string, T>;

function createFakeDb() {
  const projects: TableMap<Project> = new Map();
  const assessments: TableMap<Assessment> = new Map();
  const controlStatuses: TableMap<ControlStatus> = new Map();

  const makeTable = <T extends { id: string }>(
    store: TableMap<T>,
    indexGetter?: (item: T, field: string) => string | undefined,
  ) => ({
    get: vi.fn(async (id: string) => {
      const item = store.get(id);
      return item ? structuredClone(item) : undefined;
    }),
    put: vi.fn(async (item: T) => {
      store.set(item.id, structuredClone(item));
      return item.id;
    }),
    bulkPut: vi.fn(async (items: T[]) => {
      for (const item of items) {
        store.set(item.id, structuredClone(item));
      }
    }),
    update: vi.fn(async (id: string, changes: Partial<T>) => {
      const current = store.get(id);
      if (!current) return 0;
      const updated = { ...current, ...changes };
      if ('id' in changes && changes.id && changes.id !== id) {
        store.delete(id);
      }
      store.set(updated.id, structuredClone(updated));
      return 1;
    }),
    where: (field: string) => ({
      equals: (value: string) => ({
        toArray: async () =>
          Array.from(store.values())
            .filter((item) => (indexGetter ? indexGetter(item, field) : (item as Record<string, unknown>)[field]) === value)
            .map((item) => structuredClone(item)),
      }),
    }),
  });

  return {
    stores: { projects, assessments, controlStatuses },
    projects: makeTable(projects),
    assessments: makeTable(assessments),
    controlStatuses: makeTable(controlStatuses),
    transaction: vi.fn(async (_mode: string, _table: unknown, fn: () => Promise<void>) => fn()),
  };
}

let fakeDb: ReturnType<typeof createFakeDb>;

vi.mock('@/lib/db', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return {
    ...actual,
    getDb: vi.fn(async () => fakeDb),
  };
});

import {
  duplicateAssessment,
  setControlNotes,
  setControlOwner,
  setControlOwnerAndNotes,
} from '@/lib/storage/assessment-store';

describe('assessment-store Codex P2 fixes', () => {
  beforeEach(() => {
    fakeDb = createFakeDb();
    vi.stubGlobal('window', {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('preserves targetBaseline, system/assessor metadata, crosswalkSources, and child records when duplicating', async () => {
    fakeDb.stores.projects.set('proj-1', {
      id: 'proj-1',
      name: 'FedRAMP System',
      createdAt: 100,
      updatedAt: 100,
    });
    fakeDb.stores.assessments.set('assess-1', {
      id: 'assess-1',
      projectId: 'proj-1',
      name: 'Original High',
      description: 'Annual assessment',
      targetFrameworks: ['fedramp-rev5', 'dod-srg'],
      targetBaseline: 'high',
      systemName: 'Alpha Platform',
      assessorName: 'Alex Assessor',
      assessorOrg: 'Audit Co',
      crosswalkSources: [{ frameworkId: 'nist-csf-v2', complianceLevel: 'full' }],
      createdAt: 100,
      updatedAt: 200,
    });
    fakeDb.stores.controlStatuses.set('assess-1:fedramp-rev5:AC-2', {
      id: 'assess-1:fedramp-rev5:AC-2',
      assessmentId: 'assess-1',
      frameworkId: 'fedramp-rev5',
      controlId: 'AC-2',
      status: 'implemented',
      owner: 'Platform',
      notes: 'SSO enforced',
      updatedAt: 200,
    });

    const copy = await duplicateAssessment('assess-1', 'Original High (copy)');

    expect(copy.id).not.toBe('assess-1');
    expect(copy.name).toBe('Original High (copy)');
    expect(copy.projectId).toBe('proj-1');
    expect(copy.description).toBe('Annual assessment');
    expect(copy.targetFrameworks).toEqual(['fedramp-rev5', 'dod-srg']);
    expect(copy.targetBaseline).toBe('high');
    expect(copy.systemName).toBe('Alpha Platform');
    expect(copy.assessorName).toBe('Alex Assessor');
    expect(copy.assessorOrg).toBe('Audit Co');
    expect(copy.crosswalkSources).toEqual([{ frameworkId: 'nist-csf-v2', complianceLevel: 'full' }]);
    expect(copy.crosswalkSources).not.toBe(fakeDb.stores.assessments.get('assess-1')?.crosswalkSources);

    const storedCopy = fakeDb.stores.assessments.get(copy.id);
    expect(storedCopy?.targetBaseline).toBe('high');
    expect(storedCopy?.systemName).toBe('Alpha Platform');

    const clonedStatus = fakeDb.stores.controlStatuses.get(`${copy.id}:fedramp-rev5:AC-2`);
    expect(clonedStatus?.status).toBe('implemented');
    expect(clonedStatus?.owner).toBe('Platform');
  });

  it('updates owner and notes atomically in one transaction without losing existing control metadata', async () => {
    fakeDb.stores.controlStatuses.set('assess-1:fedramp-rev5:AC-3', {
      id: 'assess-1:fedramp-rev5:AC-3',
      assessmentId: 'assess-1',
      frameworkId: 'fedramp-rev5',
      controlId: 'AC-3',
      status: 'partially-implemented',
      owner: 'Old Owner',
      notes: 'Old notes',
      updatedAt: 100,
      autoSuggested: true,
      autoSuggestSource: 'nist-csf-v2',
      confidence: 'high',
    });

    await setControlOwnerAndNotes(
      'fedramp-rev5',
      'AC-3',
      '  Security  ',
      '  RBAC policy enforced in IAM  ',
      'assess-1',
    );

    expect(fakeDb.transaction).toHaveBeenCalledTimes(1);
    expect(fakeDb.controlStatuses.put).toHaveBeenCalledTimes(1);

    const saved = fakeDb.stores.controlStatuses.get('assess-1:fedramp-rev5:AC-3');
    expect(saved).toMatchObject({
      status: 'partially-implemented',
      owner: 'Security',
      notes: 'RBAC policy enforced in IAM',
      autoSuggested: true,
      autoSuggestSource: 'nist-csf-v2',
      confidence: 'high',
    });

    await setControlOwner('fedramp-rev5', 'AC-3', '', 'assess-1');
    expect(fakeDb.stores.controlStatuses.get('assess-1:fedramp-rev5:AC-3')).toMatchObject({
      owner: undefined,
      notes: 'RBAC policy enforced in IAM',
    });

    await setControlOwnerAndNotes('fedramp-rev5', 'AC-3', 'DevOps', undefined, 'assess-1');
    expect(fakeDb.stores.controlStatuses.get('assess-1:fedramp-rev5:AC-3')).toMatchObject({
      owner: 'DevOps',
      notes: undefined,
    });

    await setControlNotes('fedramp-rev5', 'AC-3', 'Updated notes', 'assess-1');
    expect(fakeDb.stores.controlStatuses.get('assess-1:fedramp-rev5:AC-3')).toMatchObject({
      owner: 'DevOps',
      notes: 'Updated notes',
    });
  });
});
