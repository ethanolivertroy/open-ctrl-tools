import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConversation, Assessment, AssessmentCryptoModule, ControlStatus, Project } from '@/lib/db';
import type { CmvpCertificateDetail } from '@/lib/cmvp';

type TableMap<T extends { id: string }> = Map<string, T>;

function createFakeDb() {
  const projects: TableMap<Project> = new Map();
  const assessments: TableMap<Assessment> = new Map();
  const controlStatuses: TableMap<ControlStatus> = new Map();
  const assessmentCryptoModules: TableMap<AssessmentCryptoModule> = new Map();
  const agentConversations: TableMap<AgentConversation> = new Map();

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
    delete: async (id: string) => {
      store.delete(id);
    },
    bulkDelete: async (ids: string[]) => {
      for (const id of ids) store.delete(id);
    },
    toArray: async () => Array.from(store.values()).map((item) => structuredClone(item)),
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
        delete: async () => {
          for (const [id, item] of store) {
            if ((item as Record<string, unknown>)[field] === value) store.delete(id);
          }
        },
      }),
    }),
  });

  // IndexedDB runs read-write transactions on the same store one at a time.
  let transactionQueue: Promise<unknown> = Promise.resolve();
  const transaction = <T>(_mode: string, _tables: unknown, fn: () => Promise<T>): Promise<T> => {
    const run = transactionQueue.then(fn);
    transactionQueue = run.catch(() => undefined);
    return run;
  };

  return {
    transaction,
    stores: { projects, assessments, controlStatuses, assessmentCryptoModules, agentConversations },
    projects: makeTable(projects),
    assessments: makeTable(assessments),
    controlStatuses: makeTable(controlStatuses),
    assessmentCryptoModules: makeTable(assessmentCryptoModules),
    agentConversations: makeTable(agentConversations),
  };
}

let fakeDb: ReturnType<typeof createFakeDb>;

vi.mock('@/lib/db', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return { ...actual, getDb: vi.fn(async () => fakeDb) };
});

import {
  deleteAssessment,
  duplicateAssessment,
  refreshAssessmentCryptoModuleSnapshot,
  setControlNotes,
  setControlOwner,
  setControlOwnerAndNotes,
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

  it('removes an assessment together with its statuses, crypto modules, and conversations', async () => {
    fakeDb.stores.projects.set('proj-1', { id: 'proj-1', name: 'Alpha', createdAt: 100, updatedAt: 100 });
    for (const id of ['assess-1', 'assess-2']) {
      fakeDb.stores.assessments.set(id, {
        id,
        projectId: 'proj-1',
        name: id,
        targetFrameworks: ['fedramp-rev5'],
        createdAt: 100,
        updatedAt: 100,
      });
      fakeDb.stores.controlStatuses.set(`${id}:fedramp-rev5:AC-2`, {
        id: `${id}:fedramp-rev5:AC-2`,
        assessmentId: id,
        frameworkId: 'fedramp-rev5',
        controlId: 'AC-2',
        status: 'implemented',
        updatedAt: 100,
      });
      fakeDb.stores.assessmentCryptoModules.set(`${id}:5203`, {
        id: `${id}:5203`,
        assessmentId: id,
        moduleId: '5203',
      } as AssessmentCryptoModule);
      fakeDb.stores.agentConversations.set(`conv-${id}`, {
        id: `conv-${id}`,
        assessmentId: id,
        controlId: 'AC-2',
        frameworkId: 'fedramp-rev5',
        messages: [{ role: 'user', content: 'Notes about the Alpha Platform', timestamp: 100 }],
        createdAt: 100,
        updatedAt: 100,
      } as AgentConversation);
    }

    await deleteAssessment('assess-1');

    expect([...fakeDb.stores.assessments.keys()]).toEqual(['assess-2']);
    expect([...fakeDb.stores.controlStatuses.keys()]).toEqual(['assess-2:fedramp-rev5:AC-2']);
    expect([...fakeDb.stores.assessmentCryptoModules.keys()]).toEqual(['assess-2:5203']);
    // Conversations can quote system details, so none may outlive their assessment.
    expect([...fakeDb.stores.agentConversations.keys()]).toEqual(['conv-assess-2']);
  });

  describe('control owner and notes', () => {
    const statusId = 'assess-1:fedramp-rev5:AC-2';

    function seedStatus(overrides: Partial<ControlStatus> = {}) {
      fakeDb.stores.controlStatuses.set(statusId, {
        id: statusId,
        assessmentId: 'assess-1',
        frameworkId: 'fedramp-rev5',
        controlId: 'AC-2',
        status: 'partially-implemented',
        owner: 'Old owner',
        notes: 'Old notes',
        updatedAt: 100,
        autoSuggested: true,
        autoSuggestSource: 'nist-800-53-r5',
        confidence: 'high',
        linkedCmvpModuleIds: ['5203'],
        ...overrides,
      });
    }

    it('keeps both edits when owner and notes are saved at the same time', async () => {
      seedStatus();

      await Promise.all([
        setControlOwner('fedramp-rev5', 'AC-2', 'Platform', 'assess-1'),
        setControlNotes('fedramp-rev5', 'AC-2', 'SSO enforced', 'assess-1'),
      ]);

      expect(fakeDb.stores.controlStatuses.get(statusId)).toMatchObject({
        owner: 'Platform',
        notes: 'SSO enforced',
      });
    });

    it('saves owner and notes together in one write, leaving the rest of the record alone', async () => {
      seedStatus();

      await setControlOwnerAndNotes('fedramp-rev5', 'AC-2', '  Platform  ', '  SSO enforced  ', 'assess-1');

      expect(fakeDb.stores.controlStatuses.get(statusId)).toMatchObject({
        owner: 'Platform',
        notes: 'SSO enforced',
        status: 'partially-implemented',
        autoSuggested: true,
        autoSuggestSource: 'nist-800-53-r5',
        confidence: 'high',
        linkedCmvpModuleIds: ['5203'],
      });
    });

    it('changes only the field a single setter is responsible for', async () => {
      seedStatus();

      await setControlOwner('fedramp-rev5', 'AC-2', 'Platform', 'assess-1');
      expect(fakeDb.stores.controlStatuses.get(statusId)).toMatchObject({ owner: 'Platform', notes: 'Old notes' });

      await setControlNotes('fedramp-rev5', 'AC-2', 'New notes', 'assess-1');
      expect(fakeDb.stores.controlStatuses.get(statusId)).toMatchObject({ owner: 'Platform', notes: 'New notes' });
    });

    it('clears a field when it is saved empty', async () => {
      seedStatus();

      await setControlOwnerAndNotes('fedramp-rev5', 'AC-2', '   ', '', 'assess-1');

      const record = fakeDb.stores.controlStatuses.get(statusId);
      expect(record?.owner).toBeUndefined();
      expect(record?.notes).toBeUndefined();
      expect(record?.status).toBe('partially-implemented');
    });

    it('creates a not-assessed record for a control that has no status yet', async () => {
      await setControlOwnerAndNotes('fedramp-rev5', 'AC-3', 'Platform', 'Needs review', 'assess-1');

      expect(fakeDb.stores.controlStatuses.get('assess-1:fedramp-rev5:AC-3')).toMatchObject({
        assessmentId: 'assess-1',
        frameworkId: 'fedramp-rev5',
        controlId: 'AC-3',
        status: 'not-assessed',
        owner: 'Platform',
        notes: 'Needs review',
        autoSuggested: false,
      });
    });
  });
});
