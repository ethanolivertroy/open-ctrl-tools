import { getDb, type Assessment, type ControlStatus } from '../db';
import {
  getAssessmentLabel,
  type AssessmentFrameworkId,
  type AssessmentTargetBaseline,
  normalizeStoredAssessmentBaseline,
} from '../assessment-frameworks';
import { createAssessment } from '../storage/assessment-store';

export interface CreateAssessmentInput {
  name: string,
  framework: AssessmentFrameworkId,
  baseline: AssessmentTargetBaseline,
  systemName?: string,
  assessorName?: string,
  assessorOrg?: string,
}

export async function createAssessmentWithMetadata(
  input: CreateAssessmentInput,
): Promise<Assessment> {
  const db = await getDb();
  const targetBaseline = normalizeStoredAssessmentBaseline(input.framework, input.baseline);
  const assessment = await createAssessment(
    input.name.trim(),
    [input.framework],
    `${getAssessmentLabel(input.framework, input.baseline)} gap analysis`,
  );

  await db.assessments.update(assessment.id, {
    targetBaseline,
    systemName: input.systemName?.trim() || undefined,
    assessorName: input.assessorName?.trim() || undefined,
    assessorOrg: input.assessorOrg?.trim() || undefined,
  });

  const updated = await db.assessments.get(assessment.id);
  return (updated as Assessment | undefined) ?? assessment;
}

export async function resetAssessmentProgress(
  assessmentId: string,
): Promise<Assessment | undefined> {
  const db = await getDb();
  await db.controlStatuses.where('assessmentId').equals(assessmentId).delete();
  await db.assessments.update(assessmentId, {
    crosswalkSources: [],
    updatedAt: Date.now(),
  });
  return await db.assessments.get(assessmentId) as Assessment | undefined;
}

/**
 * Decide what clearing auto-fill suggestions does to each suggested record.
 *
 * A record stays flagged `autoSuggested` until the user changes its status,
 * so one can carry an owner, notes, or CMVP links the user added afterwards.
 * Those are kept and only the suggestion is undone; untouched suggestions are
 * deleted outright.
 */
export function partitionAutoSuggestedStatuses(
  records: readonly ControlStatus[],
  now: number,
): { deleteIds: string[]; preserve: ControlStatus[] } {
  const deleteIds: string[] = [];
  const preserve: ControlStatus[] = [];
  for (const record of records) {
    const hasManualInput =
      Boolean(record.notes?.trim())
      || Boolean(record.owner?.trim())
      || (record.linkedCmvpModuleIds?.length ?? 0) > 0;
    if (!hasManualInput) {
      deleteIds.push(record.id);
      continue;
    }
    preserve.push({
      ...record,
      status: 'not-assessed',
      autoSuggested: false,
      autoSuggestSource: undefined,
      confidence: undefined,
      updatedAt: now,
    });
  }
  return { deleteIds, preserve };
}

export async function clearAssessmentAutoSuggestions(
  assessmentId: string,
): Promise<Assessment | undefined> {
  const db = await getDb();
  const autoSuggested: ControlStatus[] = await db.controlStatuses
    .where('assessmentId').equals(assessmentId)
    .filter((record: ControlStatus) => record.autoSuggested === true)
    .toArray();

  const { deleteIds, preserve } = partitionAutoSuggestedStatuses(autoSuggested, Date.now());
  if (deleteIds.length > 0) {
    await db.controlStatuses.bulkDelete(deleteIds);
  }
  if (preserve.length > 0) {
    await db.controlStatuses.bulkPut(preserve);
  }
  await db.assessments.update(assessmentId, {
    crosswalkSources: [],
    updatedAt: Date.now(),
  });

  return await db.assessments.get(assessmentId) as Assessment | undefined;
}
