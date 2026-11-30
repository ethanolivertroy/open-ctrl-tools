import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assessment, AssessmentCryptoModule, ControlStatus, Project } from '@/lib/db';
import type { CmvpCertificateDetail } from '@/lib/cmvp';

type TableMap<T extends { id: string }> = Map<string, T>;

function createFakeDb() {
  const projects: TableMap<Project> = new Map();
  const assessments: TableMap<Assessment> = new Map();
  const controlStatuses: TableMap<ControlStatus> = new Map();
  const assessmentCryptoModules: TableMap<AssessmentCryptoModule> = new Map();

  const makeTable = <T extends { id: string }>(store: TableMap<T>) => ({
    get: async (id: string) => {
      const item = store.get(id);
      return item ? structuredClone(item) : undefined;
    },
    put: async (item: T) => {
      store.set(item.id, structuredClone(item));
      return item.id;
    },
    bulkPut: async (items: T[]) => {
      for (const item of items) store.set(item.id, structuredClone(item));
    },
    // Like IndexedDB, a change to the key path moves the record to the new key.
    update: async (id: string, changes: Partial<T>) => {
      const current = store.get(id);
      if (!current) return 0;
      const updated = { ...current, ...changes };
      if (updated.id !== id) store.delete(id);
      store.set(updated.id, structuredClone(updated));
      return 1;
    },
    where: (field: string) => ({
      equals: (value: string) => ({
        toArray: async () =>
          Array.from(store.values())
            .filter((item) => (item as Record<string, unknown>)[field] === value)
            .map((item) => structuredClone(item)),
      }),
    }),
  });

  return {
    stores: { projects, assessments, controlStatuses, assessmentCryptoModules },
    projects: makeTable(projects),
    assessments: makeTable(assessments),
    controlStatuses: makeTable(controlStatuses),
    assessmentCryptoModules: makeTable(assessmentCryptoModules),
  };
}

let fakeDb: ReturnType<typeof createFakeDb>;

vi.mock('@/lib/db', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { ...actual, getDb: vi.fn(async () => fakeDb) };
});

import {
  duplicateAssessment,
  refreshAssessmentCryptoModuleSnapshot,
} from '@/lib/storage/assessment-store';

describe('assessment store', () => {
  beforeEach(() => {
    fakeDb = createFakeDb();
    vi.stubGlobal('window', {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps scope, system, assessor, and crosswalk details when duplicating an assessment', async () => {
    fakeDb.stores.projects.set('proj-1', { id: 'proj-1', name: 'Alpha', createdAt: 100, updatedAt: 100 });
    fakeDb.stores.assessments.set('assess-1', {
      id: 'assess-1',
      projectId: 'proj-1',
      name: 'Original High',
      description: 'Annual assessment',
      targetFrameworks: ['fedramp-rev5'],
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
      updatedAt: 200,
    });
    fakeDb.stores.assessmentCryptoModules.set('assess-1:5203', {
      id: 'assess-1:5203',
      assessmentId: 'assess-1',
      moduleId: '5203',
    } as AssessmentCryptoModule);

    const copy = await duplicateAssessment('assess-1', 'Copy of High');

    expect(copy.id).not.toBe('assess-1');
    expect(copy).toMatchObject({
      name: 'Copy of High',
      projectId: 'proj-1',
      description: 'Annual assessment',
      targetFrameworks: ['fedramp-rev5'],
      targetBaseline: 'high',
      systemName: 'Alpha Platform',
      assessorName: 'Alex Assessor',
      assessorOrg: 'Audit Co',
      crosswalkSources: [{ frameworkId: 'nist-csf-v2', complianceLevel: 'full' }],
    });
    expect(fakeDb.stores.assessments.get(copy.id)?.targetBaseline).toBe('high');

    // Child records are cloned under the new assessment, and the source is untouched.
    expect(fakeDb.stores.controlStatuses.get(`${copy.id}:fedramp-rev5:AC-2`)).toMatchObject({
      assessmentId: copy.id,
      status: 'implemented',
      owner: 'Platform',
    });
    expect(fakeDb.stores.assessmentCryptoModules.get(`${copy.id}:5203`)?.assessmentId).toBe(copy.id);
    expect(fakeDb.stores.assessments.get('assess-1')?.name).toBe('Original High');
    expect(fakeDb.stores.controlStatuses.has('assess-1:fedramp-rev5:AC-2')).toBe(true);
  });

  it('does not share the crosswalk source list between the original and the copy', async () => {
    fakeDb.stores.projects.set('proj-1', { id: 'proj-1', name: 'Alpha', createdAt: 100, updatedAt: 100 });
    fakeDb.stores.assessments.set('assess-1', {
      id: 'assess-1',
      projectId: 'proj-1',
      name: 'Original',
      targetFrameworks: ['fedramp-rev5'],
      crosswalkSources: [{ frameworkId: 'nist-csf-v2', complianceLevel: 'full' }],
      createdAt: 100,
      updatedAt: 200,
    });

    const copy = await duplicateAssessment('assess-1', 'Copy');
    copy.crosswalkSources?.push({ frameworkId: 'nist-800-53-r5', complianceLevel: 'partial' });

    expect(fakeDb.stores.assessments.get('assess-1')?.crosswalkSources).toHaveLength(1);
  });

  it('keeps the assessment-scoped key when a crypto module snapshot is refreshed', async () => {
    fakeDb.stores.assessmentCryptoModules.set('assess-1:5203', {
      id: 'assess-1:5203',
      assessmentId: 'assess-1',
      moduleId: '5203',
      certificateNumber: '5203',
      moduleName: 'Old name',
      stale: true,
    } as AssessmentCryptoModule);
    fakeDb.stores.assessmentCryptoModules.set('assess-2:5203', {
      id: 'assess-2:5203',
      assessmentId: 'assess-2',
      moduleId: '5203',
      certificateNumber: '5203',
      moduleName: 'Other assessment copy',
    } as AssessmentCryptoModule);

    const detail = {
      certificateNumber: '5203',
      dataset: 'active',
      vendorName: 'Example Crypto SAS',
      moduleName: 'Refreshed name',
      generatedAt: '2026-03-26T00:00:00.000000Z',
      algorithms: ['AES'],
    } as unknown as CmvpCertificateDetail;

    await refreshAssessmentCryptoModuleSnapshot('assess-1', '5203', detail);

    const modules = fakeDb.stores.assessmentCryptoModules;
    expect([...modules.keys()].sort()).toEqual(['assess-1:5203', 'assess-2:5203']);
    expect(modules.get('assess-1:5203')).toMatchObject({
      id: 'assess-1:5203',
      assessmentId: 'assess-1',
      moduleId: '5203',
      moduleName: 'Refreshed name',
      stale: false,
    });
    // The same certificate in another assessment is left alone.
    expect(modules.get('assess-2:5203')?.moduleName).toBe('Other assessment copy');
  });
});
