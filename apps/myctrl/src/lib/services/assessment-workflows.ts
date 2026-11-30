import { getDb, type Assessment } from '../db';
import {
  getAssessmentLabel,
  type AssessmentFrameworkId,
  type AssessmentTargetBaseline,
  normalizeStoredAssessmentBaseline,
} from '../assessment-frameworks';
import { getActiveProjectId } from '../storage/project-store';

export interface CreateAssessmentInput {
  name: string;
  framework: AssessmentFrameworkId;
  baseline: AssessmentTargetBaseline;
  systemName?: string;
  assessorName?: string;
  assessorOrg?: string;
}

export async function createAssessmentWithMetadata(
  input: CreateAssessmentInput,
): Promise<Assessment> {
  const db = await getDb();
  const projectId = await getActiveProjectId();
  const now = Date.now();
  const targetBaseline = normalizeStoredAssessmentBaseline(input.framework, input.baseline);
  const assessment: Assessment = {
    id: crypto.randomUUID(),
    projectId,
    name: input.name.trim(),
    description: `${getAssessmentLabel(input.framework, input.baseline)} gap analysis`,
    targetFrameworks: [input.framework],
    targetBaseline,
    systemName: input.systemName?.trim() || undefined,
    assessorName: input.assessorName?.trim() || undefined,
    assessorOrg: input.assessorOrg?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  const apply = async () => {
    await db.assessments.put(assessment);
    await db.projects.update(projectId, { updatedAt: now });
  };

  if (typeof db.transaction === 'function') {
    await db.transaction('rw', [db.assessments, db.projects], apply);
  } else {
    await apply();
  }

  return assessment;
}

export async function resetAssessmentProgress(
  assessmentId: string,
): Promise<Assessment | undefined> {
  const db = await getDb();
  const apply = async () => {
    await db.controlStatuses.where('assessmentId').equals(assessmentId).delete();
    await db.assessments.update(assessmentId, {
      crosswalkSources: [],
      updatedAt: Date.now(),
    });
    return await db.assessments.get(assessmentId) as Assessment | undefined;
  };

  if (typeof db.transaction === 'function') {
    return db.transaction('rw', [db.controlStatuses, db.assessments], apply);
  }
  return apply();
}

export async function clearAssessmentAutoSuggestions(
  assessmentId: string,
): Promise<Assessment | undefined> {
  const db = await getDb();
  const apply = async () => {
    const autoSuggested = await db.controlStatuses
      .where('assessmentId').equals(assessmentId)
      .filter(record => record.autoSuggested === true)
      .toArray();

    const toDelete: string[] = [];
    const toPreserve = [];
    const now = Date.now();

    for (const record of autoSuggested) {
      // Preserve manually entered notes/owner on auto-suggested controls instead of deleting user data.
      if (record.notes?.trim() || record.owner?.trim()) {
        toPreserve.push({
          ...record,
          status: 'not-assessed' as const,
          autoSuggested: false,
          autoSuggestSource: undefined,
          confidence: undefined,
          updatedAt: now,
        });
      } else {
        toDelete.push(record.id);
      }
    }

    if (toDelete.length > 0) {
      await db.controlStatuses.bulkDelete(toDelete);
    }
    if (toPreserve.length > 0) {
      await db.controlStatuses.bulkPut(toPreserve);
    }

    await db.assessments.update(assessmentId, {
      crosswalkSources: [],
      updatedAt: now,
    });

    return await db.assessments.get(assessmentId) as Assessment | undefined;
  };

  if (typeof db.transaction === 'function') {
    return db.transaction('rw', [db.controlStatuses, db.assessments], apply);
  }
  return apply();
}
