import type {
  AgentConversation,
  Assessment,
  AssessmentCryptoModule,
  ControlStatus,
  ImplementationStatus,
  SavedView,
} from './db';

export const ASSESSMENT_TRANSFER_KIND = 'selfgap-assessment' as const;
export const ASSESSMENT_TRANSFER_VERSION = 2 as const;

export interface AssessmentTransferBundle {
  kind: typeof ASSESSMENT_TRANSFER_KIND;
  version: typeof ASSESSMENT_TRANSFER_VERSION;
  exportedAt: string;
  assessment: Assessment;
  controlStatuses: ControlStatus[];
  assessmentCryptoModules: AssessmentCryptoModule[];
  agentConversations: AgentConversation[];
  savedViews: SavedView[];
}

export interface NormalizeAssessmentTransferOptions {
  assessmentId: string;
  projectId: string;
  now: number;
}

const IMPLEMENTATION_STATUSES = new Set<ImplementationStatus>([
  'not-assessed',
  'not-implemented',
  'partially-implemented',
  'planned',
  'implemented',
  'not-applicable',
]);

const CMVP_DATASETS = new Set(['active', 'historical', 'in_process']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutUserId<T extends object>(value: T): T {
  const sanitized = { ...value } as T & { userId?: unknown };
  delete sanitized.userId;
  return sanitized;
}

function isAssessment(value: unknown): value is Assessment {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && Array.isArray(value.targetFrameworks)
    && value.targetFrameworks.length > 0
    && value.targetFrameworks.every((framework) => typeof framework === 'string')
    && typeof value.createdAt === 'number'
    && typeof value.updatedAt === 'number';
}

function isControlStatus(value: unknown): value is ControlStatus {
  if (!isRecord(value)) return false;
  return typeof value.frameworkId === 'string'
    && typeof value.controlId === 'string'
    && typeof value.status === 'string'
    && IMPLEMENTATION_STATUSES.has(value.status as ImplementationStatus);
}

function isAssessmentCryptoModule(value: unknown): value is AssessmentCryptoModule {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.moduleId === 'string'
    && typeof value.assessmentId === 'string'
    && typeof value.dataset === 'string'
    && CMVP_DATASETS.has(value.dataset)
    && (value.certificateNumber === null || typeof value.certificateNumber === 'string')
    && typeof value.vendorName === 'string'
    && typeof value.moduleName === 'string'
    && typeof value.status === 'string'
    && (value.standard === null || typeof value.standard === 'string')
    && (value.moduleType === null || typeof value.moduleType === 'string')
    && (value.overallLevel === null || typeof value.overallLevel === 'number')
    && (value.validationDate === null || typeof value.validationDate === 'string')
    && (value.sunsetDate === null || typeof value.sunsetDate === 'string')
    && Array.isArray(value.algorithms)
    && value.algorithms.every((algorithm) => typeof algorithm === 'string')
    && (value.securityPolicyUrl === null || typeof value.securityPolicyUrl === 'string')
    && (value.certificateDetailUrl === null || typeof value.certificateDetailUrl === 'string')
    && (value.caveat === null || typeof value.caveat === 'string')
    && (value.description === null || typeof value.description === 'string')
    && (value.embodiment === null || typeof value.embodiment === 'string')
    && typeof value.addedAt === 'number'
    && typeof value.updatedAt === 'number';
}

function isAgentConversation(value: unknown): value is AgentConversation {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.assessmentId === 'string'
    && typeof value.controlId === 'string'
    && typeof value.frameworkId === 'string'
    && Array.isArray(value.messages)
    && value.messages.every((message) => (
      isRecord(message)
      && (message.role === 'user' || message.role === 'assistant')
      && typeof message.content === 'string'
      && typeof message.timestamp === 'number'
    ))
    && typeof value.createdAt === 'number'
    && typeof value.updatedAt === 'number';
}

function isSavedView(value: unknown): value is SavedView {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.projectId === 'string'
    && typeof value.assessmentId === 'string'
    && typeof value.name === 'string'
    && typeof value.prompt === 'string'
    && typeof value.viewJson === 'string'
    && typeof value.createdAt === 'number';
}

function invalidAssessmentFile(): never {
  throw new Error('Invalid selfgap assessment file');
}

function remapSavedViewJson(
  viewJson: string,
  sourceAssessmentId: string,
  assessmentId: string,
): string {
  try {
    const value = JSON.parse(viewJson) as unknown;
    return JSON.stringify(value, (key, nestedValue: unknown) => (
      key === 'assessmentId' && nestedValue === sourceAssessmentId ? assessmentId : nestedValue
    ));
  } catch {
    return invalidAssessmentFile();
  }
}

export function buildAssessmentTransferBundle(
  assessment: Assessment,
  controlStatuses: ControlStatus[],
  assessmentCryptoModules: AssessmentCryptoModule[],
  exportedAt = new Date().toISOString(),
  agentConversations: AgentConversation[] = [],
  savedViews: SavedView[] = [],
): AssessmentTransferBundle {
  return {
    kind: ASSESSMENT_TRANSFER_KIND,
    version: ASSESSMENT_TRANSFER_VERSION,
    exportedAt,
    assessment: withoutUserId(assessment),
    controlStatuses: controlStatuses.map(withoutUserId),
    assessmentCryptoModules: assessmentCryptoModules.map(withoutUserId),
    agentConversations: agentConversations.map(withoutUserId),
    savedViews: savedViews.map(withoutUserId),
  };
}

/**
 * Parse current selfgap transfer files, v1 transfer files, and the report JSON
 * format that selfgap shipped before portable assessment imports existed.
 */
export function parseAssessmentTransferBundle(value: unknown): AssessmentTransferBundle {
  if (!isRecord(value)) return invalidAssessmentFile();

  const isCurrentFormat = value.kind === ASSESSMENT_TRANSFER_KIND
    && (value.version === 1 || value.version === ASSESSMENT_TRANSFER_VERSION);
  const isLegacyGapReport = value.kind === undefined
    && value.version === 2
    && 'assessment' in value
    && 'controlStatuses' in value;

  if (!isCurrentFormat && !isLegacyGapReport) return invalidAssessmentFile();
  if (!isAssessment(value.assessment)) return invalidAssessmentFile();
  if (!Array.isArray(value.controlStatuses) || !value.controlStatuses.every(isControlStatus)) {
    return invalidAssessmentFile();
  }

  const cryptoModules = value.assessmentCryptoModules ?? [];
  if (!Array.isArray(cryptoModules) || !cryptoModules.every(isAssessmentCryptoModule)) {
    return invalidAssessmentFile();
  }

  const agentConversations = value.agentConversations ?? [];
  if (!Array.isArray(agentConversations) || !agentConversations.every(isAgentConversation)) {
    return invalidAssessmentFile();
  }

  const savedViews = value.savedViews ?? [];
  if (!Array.isArray(savedViews) || !savedViews.every(isSavedView)) {
    return invalidAssessmentFile();
  }

  return buildAssessmentTransferBundle(
    value.assessment,
    value.controlStatuses,
    cryptoModules,
    typeof value.exportedAt === 'string' ? value.exportedAt : new Date(0).toISOString(),
    agentConversations,
    savedViews,
  );
}

/** Remap portable records so importing never overwrites an existing assessment. */
export function normalizeAssessmentTransferBundle(
  value: unknown,
  options: NormalizeAssessmentTransferOptions,
): AssessmentTransferBundle {
  const source = parseAssessmentTransferBundle(value);
  const { assessmentId, projectId, now } = options;
  const importedName = source.assessment.name.endsWith(' (imported)')
    ? source.assessment.name
    : `${source.assessment.name} (imported)`;

  const assessment: Assessment = {
    ...source.assessment,
    id: assessmentId,
    projectId,
    name: importedName,
    createdAt: now,
    updatedAt: now,
  };
  delete (assessment as Assessment & { userId?: unknown }).userId;

  const controlStatuses = source.controlStatuses.map((status) => {
    const normalized = {
      ...status,
      id: `${assessmentId}:${status.frameworkId}:${status.controlId}`,
      assessmentId,
      updatedAt: now,
    };
    delete (normalized as ControlStatus & { userId?: unknown }).userId;
    return normalized;
  });

  const assessmentCryptoModules = source.assessmentCryptoModules.map((module) => {
    const normalized = {
      ...module,
      id: `${assessmentId}:${module.moduleId}`,
      assessmentId,
      addedAt: now,
      updatedAt: now,
    };
    delete (normalized as AssessmentCryptoModule & { userId?: unknown }).userId;
    return normalized;
  });

  const agentConversations = source.agentConversations.map((conversation, index) => {
    const normalized = {
      ...conversation,
      id: `${assessmentId}:conversation:${index}`,
      assessmentId,
      createdAt: now,
      updatedAt: now,
    };
    delete (normalized as AgentConversation & { userId?: unknown }).userId;
    return normalized;
  });

  const savedViews = source.savedViews.map((view, index) => {
    const normalized = {
      ...view,
      id: `${assessmentId}:saved-view:${index}`,
      projectId,
      assessmentId,
      viewJson: remapSavedViewJson(view.viewJson, source.assessment.id, assessmentId),
      createdAt: now,
    };
    delete (normalized as SavedView & { userId?: unknown }).userId;
    return normalized;
  });

  return buildAssessmentTransferBundle(
    assessment,
    controlStatuses,
    assessmentCryptoModules,
    source.exportedAt,
    agentConversations,
    savedViews,
  );
}
