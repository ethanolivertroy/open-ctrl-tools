import {
  DEFAULT_ASSESSMENT_ID,
  getDb,
  type Assessment,
  type ControlStatus,
  type ImplementationStatus,
} from '../db';
import type { MyCtrlDB } from '../db-runtime';
import { getActiveProjectId } from './project-store';

async function openDb(): Promise<MyCtrlDB> {
  return getDb();
}

async function runInTransaction<T>(
  db: MyCtrlDB,
  tables: any,
  fn: () => Promise<T>,
): Promise<T> {
  if (typeof db.transaction === 'function') {
    return db.transaction('rw', tables, fn);
  }
  return fn();
}

function makeAssessmentStatusId(assessmentId: string, frameworkId: string, controlId: string): string {
  return `${assessmentId}:${frameworkId}:${controlId}`;
}

// === Assessment CRUD ===

export async function createAssessment(
  name: string,
  targetFrameworks: string[],
  description?: string,
  projectId?: string,
): Promise<Assessment> {
  if (typeof window === 'undefined') throw new Error('Not in browser');
  const db = await openDb();
  const resolvedProjectId = projectId ?? await getActiveProjectId();
  const now = Date.now();
  const assessment: Assessment = {
    id: crypto.randomUUID(),
    projectId: resolvedProjectId,
    name,
    description,
    targetFrameworks,
    createdAt: now,
    updatedAt: now,
  };
  await runInTransaction(db, [db.assessments, db.projects], async () => {
    await db.assessments.put(assessment);
    await db.projects.update(resolvedProjectId, { updatedAt: now });
  });
  return assessment;
}

export async function getAssessments(projectId?: string): Promise<Assessment[]> {
  if (typeof window === 'undefined') return [];
  try {
    const db = await openDb();
    const resolvedProjectId = projectId ?? await getActiveProjectId();
    const assessments = await db.assessments.where('projectId').equals(resolvedProjectId).toArray();
    return assessments.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function deleteAssessment(assessmentId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  await runInTransaction(
    db,
    [db.assessments, db.controlStatuses, db.assessmentCryptoModules, db.agentConversations, db.projects],
    async () => {
      const assessment = await db.assessments.get(assessmentId);
      await db.controlStatuses.where('assessmentId').equals(assessmentId).delete();
      await db.assessmentCryptoModules.where('assessmentId').equals(assessmentId).delete();
      if (db.agentConversations) {
        const conversations = await db.agentConversations.toArray();
        const ids = conversations
          .filter((c) => c.assessmentId === assessmentId)
          .map((c) => c.id);
        if (ids.length > 0) {
          await db.agentConversations.bulkDelete(ids);
        }
      }
      await db.assessments.delete(assessmentId);
      if (assessment?.projectId) {
        await db.projects.update(assessment.projectId, { updatedAt: Date.now() });
      }
    },
  );
}

export async function duplicateAssessment(sourceId: string, newName: string): Promise<Assessment> {
  if (typeof window === 'undefined') throw new Error('Not in browser');
  const db = await openDb();
  return runInTransaction(db, [db.assessments, db.controlStatuses, db.projects], async () => {
    const source = await db.assessments.get(sourceId);
    if (!source) throw new Error(`Assessment ${sourceId} not found`);

    const now = Date.now();
    const newAssessment: Assessment = {
      id: crypto.randomUUID(),
      projectId: source.projectId,
      name: newName,
      description: source.description,
      targetFrameworks: [...source.targetFrameworks],
      createdAt: now,
      updatedAt: now,
      assessorName: source.assessorName,
      assessorOrg: source.assessorOrg,
      systemName: source.systemName,
      targetBaseline: source.targetBaseline,
      crosswalkSources: source.crosswalkSources?.map((entry) => ({ ...entry })),
    };
    await db.assessments.put(newAssessment);

    const statuses = await db.controlStatuses.where('assessmentId').equals(sourceId).toArray();
    const clonedStatuses = statuses.map(status => ({
      ...status,
      id: makeAssessmentStatusId(newAssessment.id, status.frameworkId, status.controlId),
      assessmentId: newAssessment.id,
      updatedAt: now,
    }));
    await db.controlStatuses.bulkPut(clonedStatuses);
    await db.projects.update(source.projectId, { updatedAt: now });

    return newAssessment;
  });
}

// === Control Status (assessment-aware) ===

export async function getControlStatus(
  frameworkId: string,
  controlId: string,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<ImplementationStatus> {
  if (typeof window === 'undefined') return 'not-assessed';
  try {
    const db = await openDb();
    const record = await db.controlStatuses.get(makeAssessmentStatusId(assessmentId, frameworkId, controlId));
    return record?.status || 'not-assessed';
  } catch {
    return 'not-assessed';
  }
}

export async function setControlStatus(
  frameworkId: string,
  controlId: string,
  status: ImplementationStatus,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
  owner?: string,
): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  const id = makeAssessmentStatusId(assessmentId, frameworkId, controlId);
  await runInTransaction(db, db.controlStatuses, async () => {
    const existing = await db.controlStatuses.get(id);
    await db.controlStatuses.put({
      id,
      assessmentId,
      frameworkId,
      controlId,
      status,
      owner: owner ?? existing?.owner,
      notes: existing?.notes,
      updatedAt: Date.now(),
      autoSuggested: false,
      autoSuggestSource: existing?.autoSuggestSource,
      confidence: existing?.confidence,
    });
  });
}

async function upsertControlStatusFields(
  frameworkId: string,
  controlId: string,
  assessmentId: string,
  fields: { owner?: string | undefined; notes?: string | undefined },
): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDb();
  const id = makeAssessmentStatusId(assessmentId, frameworkId, controlId);
  const applyUpdate = async () => {
    const existing = await db.controlStatuses.get(id);
    await db.controlStatuses.put({
      id,
      assessmentId,
      frameworkId,
      controlId,
      status: existing?.status || 'not-assessed',
      owner: 'owner' in fields ? fields.owner?.trim() || undefined : existing?.owner,
      notes: 'notes' in fields ? fields.notes?.trim() || undefined : existing?.notes,
      updatedAt: Date.now(),
      autoSuggested: existing?.autoSuggested ?? false,
      autoSuggestSource: existing?.autoSuggestSource,
      confidence: existing?.confidence,
    });
  };
  if (typeof db.transaction === 'function') {
    await db.transaction('rw', db.controlStatuses, applyUpdate);
  } else {
    await applyUpdate();
  }
}

export async function setControlOwner(
  frameworkId: string,
  controlId: string,
  owner: string | undefined,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  await upsertControlStatusFields(frameworkId, controlId, assessmentId, { owner });
}

export async function setControlNotes(
  frameworkId: string,
  controlId: string,
  notes: string | undefined,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  await upsertControlStatusFields(frameworkId, controlId, assessmentId, { notes });
}

export async function setControlOwnerAndNotes(
  frameworkId: string,
  controlId: string,
  owner: string | undefined,
  notes: string | undefined,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  await upsertControlStatusFields(frameworkId, controlId, assessmentId, { owner, notes });
}

export async function bulkSetControlOwner(
  frameworkId: string,
  controlIds: string[],
  owner: string | undefined,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  if (typeof window === 'undefined' || controlIds.length === 0) return;
  const db = await openDb();
  const normalizedOwner = owner?.trim() || undefined;
  const existingRecords = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
  const existingMap = new Map(
    existingRecords
      .filter((record) => record.frameworkId === frameworkId)
      .map((record) => [record.controlId, record] as const),
  );

  const timestamp = Date.now();
  await db.controlStatuses.bulkPut(controlIds.map((controlId) => {
    const existing = existingMap.get(controlId);
    return {
      id: makeAssessmentStatusId(assessmentId, frameworkId, controlId),
      assessmentId,
      frameworkId,
      controlId,
      status: existing?.status || 'not-assessed',
      owner: normalizedOwner,
      notes: existing?.notes,
      updatedAt: timestamp,
      autoSuggested: existing?.autoSuggested ?? false,
      autoSuggestSource: existing?.autoSuggestSource,
      confidence: existing?.confidence,
    };
  }));
}

export async function bulkSetControlStatus(
  frameworkId: string,
  controlIds: string[],
  status: ImplementationStatus,
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  if (typeof window === 'undefined' || controlIds.length === 0) return;
  const db = await openDb();
  const existingRecords = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
  const existingMap = new Map(
    existingRecords
      .filter((record) => record.frameworkId === frameworkId)
      .map((record) => [record.controlId, record] as const),
  );

  const timestamp = Date.now();
  await db.controlStatuses.bulkPut(controlIds.map((controlId) => {
    const existing = existingMap.get(controlId);
    return {
      id: makeAssessmentStatusId(assessmentId, frameworkId, controlId),
      assessmentId,
      frameworkId,
      controlId,
      status,
      owner: existing?.owner,
      notes: existing?.notes,
      updatedAt: timestamp,
      autoSuggested: false,
      autoSuggestSource: existing?.autoSuggestSource,
      confidence: existing?.confidence,
    };
  }));
}

export async function bulkApplyControlNotesTemplate(
  frameworkId: string,
  controlIds: string[],
  template: string,
  options?: {
    mode?: 'append' | 'replace';
  },
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<void> {
  if (typeof window === 'undefined' || controlIds.length === 0) return;
  const db = await openDb();
  const mode = options?.mode ?? 'append';
  const normalizedTemplate = template.trim();
  if (!normalizedTemplate) return;

  const existingRecords = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
  const existingMap = new Map(
    existingRecords
      .filter((record) => record.frameworkId === frameworkId)
      .map((record) => [record.controlId, record] as const),
  );

  const timestamp = Date.now();
  await db.controlStatuses.bulkPut(controlIds.map((controlId) => {
    const existing = existingMap.get(controlId);
    const existingNotes = existing?.notes?.trim();
    const nextNotes = mode === 'replace'
      ? normalizedTemplate
      : existingNotes
        ? `${existingNotes}\n\n${normalizedTemplate}`
        : normalizedTemplate;

    return {
      id: makeAssessmentStatusId(assessmentId, frameworkId, controlId),
      assessmentId,
      frameworkId,
      controlId,
      status: existing?.status || 'not-assessed',
      owner: existing?.owner,
      notes: nextNotes,
      updatedAt: timestamp,
      autoSuggested: existing?.autoSuggested ?? false,
      autoSuggestSource: existing?.autoSuggestSource,
      confidence: existing?.confidence,
    };
  }));
}

export async function getAllControlOwners(
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<Map<string, string>> {
  if (typeof window === 'undefined') return new Map();
  try {
    const db = await openDb();
    const records = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
    const map = new Map<string, string>();
    for (const record of records) {
      if (record.owner) {
        map.set(`${record.frameworkId}:${record.controlId}`, record.owner);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function getAllControlStatuses(
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<Map<string, ImplementationStatus>> {
  if (typeof window === 'undefined') return new Map();
  try {
    const db = await openDb();
    const records = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
    const map = new Map<string, ImplementationStatus>();
    for (const record of records) {
      map.set(`${record.frameworkId}:${record.controlId}`, record.status);
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function getAllControlStatusRecords(
  assessmentId: string = DEFAULT_ASSESSMENT_ID,
): Promise<Map<string, ControlStatus>> {
  if (typeof window === 'undefined') return new Map();
  try {
    const db = await openDb();
    const records = await db.controlStatuses.where('assessmentId').equals(assessmentId).toArray();
    const map = new Map<string, ControlStatus>();
    for (const record of records) {
      map.set(`${record.frameworkId}:${record.controlId}`, record);
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function compareAssessments(
  assessmentA: string,
  assessmentB: string,
): Promise<{ controlId: string; frameworkId: string; statusA: ImplementationStatus; statusB: ImplementationStatus }[]> {
  const [mapA, mapB] = await Promise.all([
    getAllControlStatuses(assessmentA),
    getAllControlStatuses(assessmentB),
  ]);

  const diffs: { controlId: string; frameworkId: string; statusA: ImplementationStatus; statusB: ImplementationStatus }[] = [];
  const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);

  for (const key of allKeys) {
    const statusA = mapA.get(key) || 'not-assessed';
    const statusB = mapB.get(key) || 'not-assessed';
    if (statusA !== statusB) {
      const [frameworkId, ...controlParts] = key.split(':');
      diffs.push({
        controlId: controlParts.join(':'),
        frameworkId,
        statusA,
        statusB,
      });
    }
  }

  return diffs;
}
