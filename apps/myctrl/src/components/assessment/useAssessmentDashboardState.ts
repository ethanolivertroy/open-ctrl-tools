import { useCallback, useEffect, useRef, useState } from 'react';
import type { Assessment } from '@/lib/db';
import { getAssessments } from '@/lib/storage/assessment-store';
import { useProjectChange } from '@/hooks/useProjectChange';

export type AssessmentDashboardViewMode = 'list' | 'dashboard' | 'controls' | 'report';

type DashboardViewState =
  | { viewMode: 'list'; activeAssessment: null; initialControlId: undefined }
  | { viewMode: 'dashboard'; activeAssessment: Assessment; initialControlId: undefined }
  | { viewMode: 'controls'; activeAssessment: Assessment; initialControlId: string | undefined }
  | { viewMode: 'report'; activeAssessment: Assessment; initialControlId: undefined };

const LIST_VIEW: DashboardViewState = {
  viewMode: 'list',
  activeAssessment: null,
  initialControlId: undefined,
};

interface OpenAssessmentOptions {
  viewMode?: Exclude<AssessmentDashboardViewMode, 'list'>;
  controlId?: string;
}

export function useAssessmentDashboardState() {
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [view, setView] = useState<DashboardViewState>(LIST_VIEW);
  const [loading, setLoading] = useState(true);
  const deepLinkHandledRef = useRef(false);
  const loadRequestIdRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadRequestIdRef.current += 1;
    };
  }, []);

  const loadAssessments = useCallback(async (options?: { showInitialSpinner?: boolean }) => {
    const requestId = ++loadRequestIdRef.current;
    if (options?.showInitialSpinner) {
      setLoading(true);
    }
    const all = await getAssessments();
    if (!mountedRef.current || loadRequestIdRef.current !== requestId) {
      return all;
    }
    setAssessments(all);
    // Keep activeAssessment synchronized with freshly loaded metadata (e.g., crosswalkSources).
    setView((prev) => {
      if (prev.viewMode === 'list') return prev;
      const updated = all.find((item) => item.id === prev.activeAssessment.id);
      if (!updated) return LIST_VIEW;
      if (updated === prev.activeAssessment) return prev;
      return { ...prev, activeAssessment: updated };
    });
    setLoading(false);
    return all;
  }, []);

  const showAssessmentList = useCallback(() => {
    setView(LIST_VIEW);
  }, []);

  const openAssessment = useCallback((assessment: Assessment, options: OpenAssessmentOptions = {}) => {
    const mode = options.viewMode ?? 'dashboard';
    if (mode === 'controls') {
      setView({
        viewMode: 'controls',
        activeAssessment: assessment,
        initialControlId: options.controlId,
      });
    } else if (mode === 'report') {
      setView({
        viewMode: 'report',
        activeAssessment: assessment,
        initialControlId: undefined,
      });
    } else {
      setView({
        viewMode: 'dashboard',
        activeAssessment: assessment,
        initialControlId: undefined,
      });
    }
  }, []);

  const showAssessmentDashboard = useCallback(() => {
    setView((prev) =>
      prev.viewMode === 'list'
        ? prev
        : { viewMode: 'dashboard', activeAssessment: prev.activeAssessment, initialControlId: undefined },
    );
  }, []);

  const showAssessmentControls = useCallback((controlId?: string) => {
    setView((prev) =>
      prev.viewMode === 'list'
        ? prev
        : { viewMode: 'controls', activeAssessment: prev.activeAssessment, initialControlId: controlId },
    );
  }, []);

  const showAssessmentReport = useCallback(() => {
    setView((prev) =>
      prev.viewMode === 'list'
        ? prev
        : { viewMode: 'report', activeAssessment: prev.activeAssessment, initialControlId: undefined },
    );
  }, []);

  const replaceActiveAssessment = useCallback((assessment: Assessment | null) => {
    if (!assessment) {
      setView(LIST_VIEW);
      return;
    }
    setView((prev) =>
      prev.viewMode === 'list'
        ? { viewMode: 'dashboard', activeAssessment: assessment, initialControlId: undefined }
        : { ...prev, activeAssessment: assessment },
    );
  }, []);

  const handleProjectChange = useCallback(async () => {
    setView(LIST_VIEW);
    await loadAssessments();
  }, [loadAssessments]);

  useEffect(() => {
    void loadAssessments({ showInitialSpinner: true });
  }, [loadAssessments]);

  useProjectChange(() => {
    void handleProjectChange();
  });

  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    if (loading || typeof window === 'undefined') return;

    deepLinkHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const assessmentId = params.get('assessmentId');
    const controlId = params.get('controlId') ?? undefined;
    if (!assessmentId) return;

    const target = assessments.find((assessment) => assessment.id === assessmentId);
    if (!target) return;

    openAssessment(target, {
      viewMode: controlId ? 'controls' : 'dashboard',
      controlId,
    });
  }, [assessments, loading, openAssessment]);

  return {
    assessments,
    activeAssessment: view.activeAssessment,
    viewMode: view.viewMode,
    initialControlId: view.initialControlId,
    loading,
    loadAssessments,
    handleProjectChange,
    openAssessment,
    replaceActiveAssessment,
    showAssessmentControls,
    showAssessmentDashboard,
    showAssessmentList,
    showAssessmentReport,
  };
}
