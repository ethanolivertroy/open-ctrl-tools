import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AgentConversation,
  Assessment,
  ControlStatus,
  SavedView,
} from '../../db';
import {
  exportAssessmentTransferBundle,
  importAssessmentTransferBundle,
} from '../assessment-transfer-service';

const assessment: Assessment = {
  id: 'assessment-old',
  projectId: 'project-old',
  name: 'FedRAMP High readiness',
  targetFrameworks: ['fedramp-rev5'],
  targetBaseline: 'high',
  createdAt: 100,
  updatedAt: 200,
};

const status: ControlStatus = {
  id: 'assessment-old:fedramp-rev5:AC-1',
  assessmentId: 'assessment-old',
  frameworkId: 'fedramp-rev5',
  controlId: 'AC-1',
  status: 'partially-implemented',
  updatedAt: 200,
};

const conversation: AgentConversation = {
  id: 'conversation-old',
  assessmentId: 'assessment-old',
  frameworkId: 'fedramp-rev5',
  controlId: 'AC-1',
  messages: [{ role: 'user', content: 'Review this control.', timestamp: 150 }],
  createdAt: 150,
  updatedAt: 200,
};

const savedView: SavedView = {
  id: 'view-old',
  projectId: 'project-old',
  assessmentId: 'assessment-old',
  name: 'AC gaps',
  prompt: 'Show AC gaps',
  viewJson: '{}',
  createdAt: 180,
};

const db = {
  assessments: {
    get: vi.fn(),
    add: vi.fn(),
  },
  controlStatuses: {
    where: vi.fn(),
    bulkPut: vi.fn(),
  },
  assessmentCryptoModules: {
    where: vi.fn(),
    bulkPut: vi.fn(),
  },
  agentConversations: {
    toArray: vi.fn(),
    bulkPut: vi.fn(),
  },
  savedViews: {
    toArray: vi.fn(),
    bulkPut: vi.fn(),
  },
  projects: {
    update: vi.fn(),
  },
  transaction: vi.fn(async (...args: unknown[]) => {
    const callback = args.at(-1) as () => Promise<void>;
    await callback();
  }),
};

vi.mock('../../db', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../db')>();
  return { ...original, getDb: vi.fn(async () => db) };
});

vi.mock('../../storage/project-store', () => ({
  getActiveProjectId: vi.fn(async () => 'project-active'),
}));

function whereEquals<T>(records: T[]) {
  return { equals: vi.fn(() => ({ toArray: vi.fn(async () => records) })) };
}

describe('assessment transfer service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.assessments.get.mockResolvedValue(assessment);
    db.controlStatuses.where.mockReturnValue(whereEquals([status]));
    db.assessmentCryptoModules.where.mockReturnValue(whereEquals([]));
    db.agentConversations.toArray.mockResolvedValue([conversation]);
    db.savedViews.toArray.mockResolvedValue([savedView]);
  });

  it('exports every record scoped to an assessment', async () => {
    const bundle = await exportAssessmentTransferBundle('assessment-old');

    expect(bundle.assessment).toEqual(assessment);
    expect(bundle.controlStatuses).toEqual([status]);
    expect(bundle.agentConversations).toEqual([conversation]);
    expect(bundle.savedViews).toEqual([savedView]);
    expect(db.controlStatuses.where).toHaveBeenCalledWith('assessmentId');
  });

  it('imports into the active project as a new assessment in one transaction', async () => {
    const source = await exportAssessmentTransferBundle('assessment-old');
    const imported = await importAssessmentTransferBundle(source, {
      assessmentId: 'assessment-new',
      now: 500,
    });

    expect(imported).toMatchObject({
      id: 'assessment-new',
      projectId: 'project-active',
      name: 'FedRAMP High readiness (imported)',
    });
    expect(db.transaction).toHaveBeenCalledOnce();
    expect(db.assessments.add).toHaveBeenCalledWith(expect.objectContaining({ id: 'assessment-new' }));
    expect(db.controlStatuses.bulkPut).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'assessment-new:fedramp-rev5:AC-1' }),
    ]);
    expect(db.agentConversations.bulkPut).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'assessment-new:conversation:0' }),
    ]);
    expect(db.savedViews.bulkPut).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'assessment-new:saved-view:0', projectId: 'project-active' }),
    ]);
    expect(db.projects.update).toHaveBeenCalledWith('project-active', { updatedAt: 500 });
  });

  it('rejects an ID collision instead of overwriting an existing assessment', async () => {
    const source = await exportAssessmentTransferBundle('assessment-old');
    db.assessments.add.mockRejectedValueOnce(new Error('ConstraintError'));

    await expect(importAssessmentTransferBundle(source, {
      assessmentId: 'assessment-old',
      now: 500,
    })).rejects.toThrow('ConstraintError');
    expect(db.controlStatuses.bulkPut).not.toHaveBeenCalled();
  });

  it('fails clearly when the requested assessment does not exist', async () => {
    db.assessments.get.mockResolvedValue(undefined);

    await expect(exportAssessmentTransferBundle('missing')).rejects.toThrow('Assessment not found');
  });
});
