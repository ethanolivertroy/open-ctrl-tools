import { describe, expect, it } from 'vitest';
import type {
  AgentConversation,
  Assessment,
  AssessmentCryptoModule,
  ControlStatus,
  SavedView,
} from '../db';
import {
  buildAssessmentTransferBundle,
  normalizeAssessmentTransferBundle,
} from '../assessment-transfer';

const assessment: Assessment = {
  id: 'assessment-old',
  projectId: 'project-old',
  name: 'FedRAMP High readiness',
  targetFrameworks: ['fedramp-rev5'],
  targetBaseline: 'high',
  systemName: 'Production',
  createdAt: 100,
  updatedAt: 200,
};

const status: ControlStatus = {
  id: 'assessment-old:fedramp-rev5:AC-1',
  assessmentId: 'assessment-old',
  frameworkId: 'fedramp-rev5',
  controlId: 'AC-1',
  status: 'partially-implemented',
  notes: 'Policy exists; review cadence is not documented.',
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
  viewJson: JSON.stringify({
    type: 'View',
    title: 'assessment-old',
    components: [{ type: 'AssessmentRemediationQueue', assessmentId: 'assessment-old' }],
  }),
  createdAt: 180,
};

const cryptoModule: AssessmentCryptoModule = {
  id: 'assessment-old:module-1',
  moduleId: 'module-1',
  assessmentId: 'assessment-old',
  dataset: 'active',
  certificateNumber: '1234',
  vendorName: 'Example Vendor',
  moduleName: 'Example Module',
  standard: 'FIPS 140-3',
  status: 'Active',
  moduleType: 'Software',
  overallLevel: 1,
  validationDate: '2026-01-01',
  sunsetDate: null,
  algorithms: ['AES'],
  securityPolicyUrl: null,
  certificateDetailUrl: null,
  caveat: null,
  description: null,
  embodiment: null,
  addedAt: 100,
  updatedAt: 200,
};

describe('assessment transfer bundles', () => {
  it('builds a portable bundle with an explicit format marker', () => {
    const bundle = buildAssessmentTransferBundle(assessment, [status], [], '2026-08-10T17:00:00.000Z');

    expect(bundle).toMatchObject({
      kind: 'selfgap-assessment',
      version: 2,
      exportedAt: '2026-08-10T17:00:00.000Z',
      assessment: { id: 'assessment-old', name: 'FedRAMP High readiness' },
    });
    expect(bundle.controlStatuses).toEqual([status]);
    expect(bundle.agentConversations).toEqual([]);
    expect(bundle.savedViews).toEqual([]);
  });

  it('strips persisted user identifiers from every export record type', () => {
    const withUserId = <T extends object>(value: T): T => ({ ...value, userId: 'source-user' });
    const bundle = buildAssessmentTransferBundle(
      withUserId(assessment),
      [withUserId(status)],
      [withUserId(cryptoModule)],
      undefined,
      [withUserId(conversation)],
      [withUserId(savedView)],
    );

    expect(bundle.assessment).not.toHaveProperty('userId');
    expect(bundle.controlStatuses[0]).not.toHaveProperty('userId');
    expect(bundle.assessmentCryptoModules[0]).not.toHaveProperty('userId');
    expect(bundle.agentConversations[0]).not.toHaveProperty('userId');
    expect(bundle.savedViews[0]).not.toHaveProperty('userId');
  });

  it('remaps all assessment-scoped records into the active project', () => {
    const bundle = buildAssessmentTransferBundle(
      assessment,
      [status],
      [],
      '2026-08-10T17:00:00.000Z',
      [conversation],
      [savedView],
    );
    const imported = normalizeAssessmentTransferBundle(bundle, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    });

    expect(imported.assessment).toMatchObject({
      id: 'assessment-new',
      projectId: 'project-new',
      name: 'FedRAMP High readiness (imported)',
      createdAt: 500,
      updatedAt: 500,
    });
    expect(imported.controlStatuses).toEqual([
      expect.objectContaining({
        id: 'assessment-new:fedramp-rev5:AC-1',
        assessmentId: 'assessment-new',
        controlId: 'AC-1',
        notes: status.notes,
        updatedAt: 500,
      }),
    ]);
    expect(imported.agentConversations).toEqual([
      expect.objectContaining({
        id: 'assessment-new:conversation:0',
        assessmentId: 'assessment-new',
        updatedAt: 500,
      }),
    ]);
    expect(imported.savedViews).toEqual([
      expect.objectContaining({
        id: 'assessment-new:saved-view:0',
        assessmentId: 'assessment-new',
        projectId: 'project-new',
      }),
    ]);
    expect(JSON.parse(imported.savedViews[0].viewJson)).toMatchObject({
      title: 'assessment-old',
      components: [{ assessmentId: 'assessment-new' }],
    });
  });

  it('accepts the existing gap-report JSON export as an import source', () => {
    const legacyReport = {
      version: 2,
      exportedAt: '2026-08-10T17:00:00.000Z',
      assessment,
      score: null,
      controlStatuses: [status],
      assessmentCryptoModules: [],
    };

    const imported = normalizeAssessmentTransferBundle(legacyReport, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    });

    expect(imported.assessment.id).toBe('assessment-new');
    expect(imported.controlStatuses).toHaveLength(1);
  });

  it('accepts v1 transfer bundles with no conversation or saved-view arrays', () => {
    const v1Bundle = {
      ...buildAssessmentTransferBundle(assessment, [status], []),
      version: 1,
      agentConversations: undefined,
      savedViews: undefined,
    };

    const imported = normalizeAssessmentTransferBundle(v1Bundle, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    });

    expect(imported.version).toBe(2);
    expect(imported.agentConversations).toEqual([]);
    expect(imported.savedViews).toEqual([]);
  });

  it('rejects unrelated JSON instead of writing partial data', () => {
    expect(() => normalizeAssessmentTransferBundle({ version: 1, data: {} }, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    })).toThrow('Invalid selfgap assessment file');
  });

  it('rejects malformed crypto algorithm entries before persistence', () => {
    const bundle = buildAssessmentTransferBundle(assessment, [status], [cryptoModule]);
    const malformed = {
      ...bundle,
      assessmentCryptoModules: [{ ...cryptoModule, algorithms: [1, 2] }],
    };

    expect(() => normalizeAssessmentTransferBundle(malformed, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    })).toThrow('Invalid selfgap assessment file');
  });

  it('rejects malformed saved-view JSON before persistence', () => {
    const bundle = buildAssessmentTransferBundle(
      assessment,
      [status],
      [],
      undefined,
      [],
      [{ ...savedView, viewJson: '{not-json' }],
    );

    expect(() => normalizeAssessmentTransferBundle(bundle, {
      assessmentId: 'assessment-new',
      projectId: 'project-new',
      now: 500,
    })).toThrow('Invalid selfgap assessment file');
  });
});
