import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Assessment } from '@/lib/db';
import {
  getAssessmentBaselineOptions,
  getDefaultAssessmentBaseline,
  type AssessmentFrameworkId,
  type AssessmentTargetBaseline,
} from '@/lib/assessment-frameworks';
import {
  clearAssessmentAutoSuggestions,
  createAssessmentWithMetadata,
  resetAssessmentProgress,
} from '@/lib/services/assessment-workflows';
import {
  deleteAssessment,
  duplicateAssessment,
} from '@/lib/storage/assessment-store';

export type AssessmentBusyAction =
  | 'idle'
  | 'creating'
  | 'deleting'
  | 'resetting'
  | 'clearing'
  | 'duplicating';

interface AssessmentDashboardActionsOptions {
  activeAssessment: Assessment | null;
  loadAssessments: () => Promise<Assessment[]>;
  openAssessment: (assessment: Assessment) => void;
  replaceActiveAssessment: (assessment: Assessment | null) => void;
  refreshScore: () => Promise<void>;
}

function getInitialFramework(): AssessmentFrameworkId {
  return 'fedramp-rev5';
}

function getInitialBaseline(): AssessmentTargetBaseline {
  return 'moderate';
}

export function useAssessmentDashboardActions({
  activeAssessment,
  loadAssessments,
  openAssessment,
  replaceActiveAssessment,
  refreshScore,
}: AssessmentDashboardActionsOptions) {
  const [showCreate, setShowCreate] = useState(false);
  const [formName, setFormName] = useState('');
  const [formFramework, setFormFramework] = useState<AssessmentFrameworkId>(getInitialFramework());
  const [formBaseline, setFormBaseline] = useState<AssessmentTargetBaseline>(getInitialBaseline());
  const [formSystemName, setFormSystemName] = useState('');
  const [formAssessorName, setFormAssessorName] = useState('');
  const [formAssessorOrg, setFormAssessorOrg] = useState('');
  const [showCrosswalk, setShowCrosswalk] = useState(false);
  const [busyAction, setBusyAction] = useState<AssessmentBusyAction>('idle');
  const [actionError, setActionError] = useState<string | null>(null);
  const busyRef = useRef<AssessmentBusyAction>('idle');

  // Reset overlays whenever switching assessments or navigating back to the list.
  const activeAssessmentId = activeAssessment?.id ?? null;
  useEffect(() => {
    setShowCrosswalk(false);
    setActionError(null);
    if (activeAssessmentId !== null) {
      setShowCreate(false);
    }
  }, [activeAssessmentId]);

  const resetCreateForm = useCallback(() => {
    setFormName('');
    setFormFramework(getInitialFramework());
    setFormBaseline(getInitialBaseline());
    setFormSystemName('');
    setFormAssessorName('');
    setFormAssessorOrg('');
  }, []);

  const closeCreate = useCallback(() => {
    setShowCreate(false);
    setActionError(null);
    resetCreateForm();
  }, [resetCreateForm]);

  const formBaselineOptions = useMemo(
    () => getAssessmentBaselineOptions(formFramework),
    [formFramework],
  );

  const handleFrameworkChange = useCallback((value: AssessmentFrameworkId) => {
    setFormFramework(value);
    setFormBaseline(getDefaultAssessmentBaseline(value) as AssessmentTargetBaseline);
  }, []);

  const runAction = useCallback(async (action: Exclude<AssessmentBusyAction, 'idle'>, fn: () => Promise<void>) => {
    if (busyRef.current !== 'idle') return;
    busyRef.current = action;
    setBusyAction(action);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Assessment action failed.');
    } finally {
      busyRef.current = 'idle';
      setBusyAction('idle');
    }
  }, []);

  const handleCreate = useCallback(async () => {
    if (!formName.trim()) return;
    await runAction('creating', async () => {
      const assessment = await createAssessmentWithMetadata({
        name: formName,
        framework: formFramework,
        baseline: formBaseline,
        systemName: formSystemName,
        assessorName: formAssessorName,
        assessorOrg: formAssessorOrg,
      });

      closeCreate();
      await loadAssessments();
      openAssessment(assessment);
    });
  }, [
    closeCreate,
    formAssessorName,
    formAssessorOrg,
    formBaseline,
    formFramework,
    formName,
    formSystemName,
    loadAssessments,
    openAssessment,
    runAction,
  ]);

  const handleDelete = useCallback(async (id: string) => {
    if (busyRef.current !== 'idle') return;
    if (!window.confirm('Delete this assessment and all its control statuses?')) return;

    await runAction('deleting', async () => {
      await deleteAssessment(id);
      if (activeAssessment?.id === id) {
        replaceActiveAssessment(null);
      }
      await loadAssessments();
    });
  }, [activeAssessment?.id, loadAssessments, replaceActiveAssessment, runAction]);

  const handleReset = useCallback(async (id: string) => {
    if (busyRef.current !== 'idle') return;
    if (!window.confirm('Reset all control statuses to "Not Assessed"? The assessment itself will be kept.')) return;

    await runAction('resetting', async () => {
      const refreshed = await resetAssessmentProgress(id);
      await loadAssessments();
      if (activeAssessment?.id === id) {
        replaceActiveAssessment(refreshed ?? null);
        await refreshScore();
      }
    });
  }, [activeAssessment?.id, loadAssessments, refreshScore, replaceActiveAssessment, runAction]);

  const handleClearAutoSuggestions = useCallback(async (id: string) => {
    if (busyRef.current !== 'idle') return;
    if (!window.confirm('Clear all auto-suggested statuses? Manually set statuses and notes will be kept.')) return;

    await runAction('clearing', async () => {
      const refreshed = await clearAssessmentAutoSuggestions(id);
      await loadAssessments();
      if (activeAssessment?.id === id) {
        replaceActiveAssessment(refreshed ?? null);
        await refreshScore();
      }
    });
  }, [activeAssessment?.id, loadAssessments, refreshScore, replaceActiveAssessment, runAction]);

  const handleDuplicate = useCallback(async (id: string, name: string) => {
    await runAction('duplicating', async () => {
      await duplicateAssessment(id, `${name} (copy)`);
      await loadAssessments();
    });
  }, [loadAssessments, runAction]);

  const handleCrosswalkApplied = useCallback(async () => {
    await Promise.all([refreshScore(), loadAssessments()]);
  }, [loadAssessments, refreshScore]);

  return {
    showCreate,
    setShowCreate,
    closeCreate,
    formName,
    setFormName,
    formFramework,
    setFormFramework: handleFrameworkChange,
    formBaseline,
    setFormBaseline,
    formSystemName,
    setFormSystemName,
    formAssessorName,
    setFormAssessorName,
    formAssessorOrg,
    setFormAssessorOrg,
    formBaselineOptions,
    handleFrameworkChange,
    handleCreate,
    handleDelete,
    handleReset,
    handleClearAutoSuggestions,
    handleDuplicate,
    showCrosswalk,
    setShowCrosswalk,
    handleCrosswalkApplied,
    busyAction,
    actionError,
  };
}
