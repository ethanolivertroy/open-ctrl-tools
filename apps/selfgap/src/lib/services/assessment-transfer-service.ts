import {
  getDb,
  type AgentConversation,
  type Assessment,
  type SavedView,
} from '../db';
import type { SelfgapDB } from '../db-runtime';
import {
  buildAssessmentTransferBundle,
  normalizeAssessmentTransferBundle,
  type AssessmentTransferBundle,
} from '../assessment-transfer';
import { getActiveProjectId } from '../storage/project-store';

interface ImportAssessmentTransferOptions {
  assessmentId?: string;
  projectId?: string;
  now?: number;
}

async function openDb(): Promise<SelfgapDB> {
  return getDb();
}

export async function exportAssessmentTransferBundle(
  assessmentId: string,
): Promise<AssessmentTransferBundle> {
  const db = await openDb();
  const assessment = await db.assessments.get(assessmentId);
  if (!assessment) {
    throw new Error(`Assessment not found: ${assessmentId}`);
  }

  const [controlStatuses, assessmentCryptoModules, conversations, savedViews] = await Promise.all([
    db.controlStatuses.where('assessmentId').equals(assessmentId).toArray(),
    db.assessmentCryptoModules.where('assessmentId').equals(assessmentId).toArray(),
    db.agentConversations.toArray(),
    db.savedViews.toArray(),
  ]);

  return buildAssessmentTransferBundle(
    assessment,
    controlStatuses,
    assessmentCryptoModules,
    undefined,
    conversations.filter((conversation: AgentConversation) => conversation.assessmentId === assessmentId),
    savedViews.filter((view: SavedView) => view.assessmentId === assessmentId),
  );
}

export async function importAssessmentTransferBundle(
  source: unknown,
  options: ImportAssessmentTransferOptions = {},
): Promise<Assessment> {
  const db = await openDb();
  const projectId = options.projectId ?? await getActiveProjectId();
  const now = options.now ?? Date.now();
  const assessmentId = options.assessmentId ?? crypto.randomUUID();
  const bundle = normalizeAssessmentTransferBundle(source, {
    assessmentId,
    projectId,
    now,
  });

  const transaction = (db as unknown as {
    transaction: (...args: unknown[]) => Promise<void>;
  }).transaction.bind(db);

  await transaction(
    'rw',
    db.assessments,
    db.controlStatuses,
    db.assessmentCryptoModules,
    db.agentConversations,
    db.savedViews,
    db.projects,
    async () => {
      // `add` rejects the transaction if an ID already exists. The default ID
      // is random, but this also guarantees imports can never overwrite a
      // source assessment or another existing assessment on collision.
      await db.assessments.add(bundle.assessment);
      if (bundle.controlStatuses.length > 0) {
        await db.controlStatuses.bulkPut(bundle.controlStatuses);
      }
      if (bundle.assessmentCryptoModules.length > 0) {
        await db.assessmentCryptoModules.bulkPut(bundle.assessmentCryptoModules);
      }
      if (bundle.agentConversations.length > 0) {
        await db.agentConversations.bulkPut(bundle.agentConversations);
      }
      if (bundle.savedViews.length > 0) {
        await db.savedViews.bulkPut(bundle.savedViews);
      }
      await db.projects.update(projectId, { updatedAt: now });
    },
  );

  return bundle.assessment;
}
