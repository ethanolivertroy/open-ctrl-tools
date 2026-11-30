import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getFrameworkConfig } from '@/data/controls';
import { getAssessmentLabel } from '@/lib/assessment-frameworks';
import { OWNER_COLORS, STATUS_COLORS, STATUS_LABELS, type ImplementationStatus } from '@/lib/db';
import {
  loadAssessmentViewSnapshot,
  type AssessmentEvidenceItem,
  type AssessmentGapItem,
  type AssessmentRemediationItem,
  type AssessmentViewRequest,
  type AssessmentViewSnapshot,
} from '@/lib/services/assessment-view-data';
import {
  bulkApplyControlNotesTemplate,
  bulkSetControlStatus,
  bulkSetControlOwner,
  setControlNotes,
  setControlOwner,
} from '@/lib/storage/assessment-store';
import { getActiveProject } from '@/lib/storage/project-store';
import { saveView as saveSavedView } from '@/lib/storage/saved-view-store';
import type { Component, View } from './catalog';

interface ComponentProps<T extends Component['type']> {
  config: Extract<Component, { type: T }>;
}

const IMPLEMENTATION_STATUS_OPTIONS: ImplementationStatus[] = [
  'not-assessed',
  'not-implemented',
  'partially-implemented',
  'planned',
  'implemented',
  'not-applicable',
];

function ErrorMessage({ message }: { message: string }) {
  return (
    <Card className="bg-red-500/5 border-red-500/30">
      <CardContent className="p-4">
        <p className="text-sm text-red-700 dark:text-red-400">{message}</p>
      </CardContent>
    </Card>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <Card className="bg-muted/30 border-border">
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  );
}

function useAssessmentSnapshot(request: AssessmentViewRequest) {
  const [snapshot, setSnapshot] = React.useState<AssessmentViewSnapshot | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const includeStatusesKey = JSON.stringify(request.includeStatuses ?? []);
  const refresh = React.useCallback(() => {
    setRefreshKey((current) => current + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    loadAssessmentViewSnapshot(request)
      .then(result => {
        if (cancelled) return;
        setSnapshot(result);
        setLoading(false);
      })
      .catch(err => {
        if (cancelled) return;
        setSnapshot(null);
        setError(err instanceof Error ? err.message : 'Failed to load assessment snapshot.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [request.assessmentId, request.baseline, request.frameworkId, includeStatusesKey, refreshKey]);

  return { snapshot, loading, error, refresh };
}

function groupAssessmentGaps(
  gaps: AssessmentGapItem[],
  groupBy: 'status' | 'family' | 'none',
): Array<[string, AssessmentGapItem[]]> {
  if (groupBy === 'none') {
    return [['Priority gaps', gaps]];
  }

  const groups = new Map<string, AssessmentGapItem[]>();
  for (const gap of gaps) {
    const key = groupBy === 'family' ? gap.family : gap.status;
    const group = groups.get(key) ?? [];
    group.push(gap);
    groups.set(key, group);
  }

  const entries = Array.from(groups.entries());
  if (groupBy === 'family') {
    return entries.sort((left, right) => left[0].localeCompare(right[0]));
  }

  const order = [
    'not-assessed',
    'not-implemented',
    'partially-implemented',
    'planned',
    'implemented',
    'not-applicable',
  ];
  return entries.sort((left, right) => order.indexOf(left[0]) - order.indexOf(right[0]));
}

function groupAssessmentRemediationItems(
  items: AssessmentRemediationItem[],
  groupBy: 'status' | 'family' | 'owner' | 'none',
): Array<[string, AssessmentRemediationItem[]]> {
  if (groupBy === 'none') {
    return [['Remediation queue', items]];
  }

  const groups = new Map<string, AssessmentRemediationItem[]>();
  for (const item of items) {
    const key = groupBy === 'family'
      ? item.family
      : groupBy === 'owner'
        ? item.owner || 'Unassigned'
        : item.status;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  const entries = Array.from(groups.entries());
  if (groupBy === 'family' || groupBy === 'owner') {
    return entries.sort((left, right) => left[0].localeCompare(right[0]));
  }

  const order = [
    'not-implemented',
    'partially-implemented',
    'planned',
    'not-assessed',
    'implemented',
    'not-applicable',
  ];
  return entries.sort((left, right) => order.indexOf(left[0]) - order.indexOf(right[0]));
}

function groupAssessmentEvidenceItems(
  items: AssessmentEvidenceItem[],
  groupBy: 'status' | 'family' | 'none',
): Array<[string, AssessmentEvidenceItem[]]> {
  if (groupBy === 'none') {
    return [['Evidence queue', items]];
  }

  const groups = new Map<string, AssessmentEvidenceItem[]>();
  for (const item of items) {
    const key = groupBy === 'family' ? item.family : item.status;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  const entries = Array.from(groups.entries());
  if (groupBy === 'family') {
    return entries.sort((left, right) => left[0].localeCompare(right[0]));
  }

  const order = [
    'not-assessed',
    'not-implemented',
    'partially-implemented',
    'planned',
    'implemented',
    'not-applicable',
  ];
  return entries.sort((left, right) => order.indexOf(left[0]) - order.indexOf(right[0]));
}

function truncateNote(note?: string, maxLength = 140): string | null {
  const trimmed = note?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength).trimEnd()}...`;
}

function buildAssessmentControlHref(assessmentId: string, controlId: string): string {
  const params = new URLSearchParams({
    assessmentId,
    controlId,
  });
  return `/assess?${params.toString()}`;
}

function slugifyLabel(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function downloadTextFile(content: string, filename: string, mimeType = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatRemediationQueueMarkdown(
  assessmentName: string,
  queueLabel: string,
  items: AssessmentRemediationItem[],
): string {
  const lines = [
    `# ${assessmentName} - ${queueLabel}`,
    '',
    `Exported ${new Date().toISOString()}`,
    '',
  ];

  for (const item of items) {
    lines.push(`## ${item.controlId} - ${item.title}`);
    lines.push(`- Status: ${STATUS_LABELS[item.status]}`);
    lines.push(`- Family: ${item.family}`);
    lines.push(`- Owner: ${item.owner || 'Unassigned'}`);
    lines.push(`- Assessment questions: ${item.assessmentQuestionCount}`);
    if (item.evidenceItemCount > 0) {
      lines.push(`- Evidence items: ${item.evidenceItemCount}`);
    }
    if (item.linkedCmvpModuleCount > 0) {
      lines.push(`- Linked CMVP modules: ${item.linkedCmvpModuleCount}`);
    }
    if (item.notes?.trim()) {
      lines.push('- Notes:');
      lines.push(item.notes.trim());
    } else {
      lines.push('- Notes: None');
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

function formatEvidenceQueueMarkdown(
  assessmentName: string,
  queueLabel: string,
  items: AssessmentEvidenceItem[],
): string {
  const lines = [
    `# ${assessmentName} - ${queueLabel}`,
    '',
    `Exported ${new Date().toISOString()}`,
    '',
  ];

  for (const item of items) {
    lines.push(`## ${item.controlId} - ${item.title}`);
    lines.push(`- Status: ${STATUS_LABELS[item.status]}`);
    lines.push(`- Family: ${item.family}`);
    lines.push(`- Assessment questions: ${item.assessmentQuestionCount}`);
    if (item.evidenceItemCount > 0) {
      lines.push(`- Evidence items: ${item.evidenceItemCount}`);
    }
    if (item.frequency) {
      lines.push(`- Frequency: ${item.frequency}`);
    }
    if (item.application) {
      lines.push(`- Application: ${item.application}`);
    }
    if (item.linkedCmvpModuleCount > 0) {
      lines.push(`- Linked CMVP modules: ${item.linkedCmvpModuleCount}`);
    }
    if (item.evidenceHighlights.length > 0) {
      lines.push('- Evidence focus:');
      for (const highlight of item.evidenceHighlights) {
        lines.push(`  - ${highlight}`);
      }
    }
    if (item.notes?.trim()) {
      lines.push('- Evidence notes:');
      lines.push(item.notes.trim());
    } else {
      lines.push('- Evidence notes: None');
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

function buildAssessmentQueuePresetView(
  title: string,
  description: string,
  queueComponent: Extract<Component, { type: 'AssessmentRemediationQueue' | 'AssessmentEvidenceQueue' }>,
  snapshot: AssessmentViewSnapshot,
): View {
  return {
    title,
    description,
    components: [
      {
        type: 'AssessmentOverview',
        frameworkId: snapshot.frameworkId,
        assessmentId: snapshot.assessment.id,
        baseline: snapshot.baseline,
        showStatusBreakdown: false,
        showMetadata: true,
      },
      queueComponent,
    ],
  };
}

function buildQueueProjectArtifactMarkdown(options: {
  projectName: string;
  assessmentName: string;
  frameworkName: string;
  baselineLabel: string;
  queueLabel: string;
  visibleCount: number;
  systemName?: string;
  queueMarkdown: string;
}): string {
  const {
    projectName,
    assessmentName,
    frameworkName,
    baselineLabel,
    queueLabel,
    visibleCount,
    systemName,
    queueMarkdown,
  } = options;

  const lines = [
    '# Assessment Workbench Artifact',
    '',
    `- Project: ${projectName}`,
    `- Assessment: ${assessmentName}`,
    `- Framework: ${frameworkName}`,
    `- Scope: ${baselineLabel}`,
    `- Queue: ${queueLabel}`,
    `- Visible controls: ${visibleCount}`,
    `- Exported: ${new Date().toISOString()}`,
  ];

  if (systemName?.trim()) {
    lines.push(`- System: ${systemName.trim()}`);
  }

  lines.push('', '## Queue Snapshot', '', queueMarkdown);
  return lines.join('\n').trim();
}

function QueueActionButton({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      className="inline-flex items-center justify-center rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
    >
      {children}
    </a>
  );
}

function AssessmentRemediationQueueCard({
  assessmentId,
  frameworkId,
  item,
  showOwners,
  showNotes,
  onSaved,
}: {
  assessmentId: string;
  frameworkId: string;
  item: AssessmentRemediationItem;
  showOwners: boolean;
  showNotes: boolean;
  onSaved: () => void;
}) {
  const notePreview = truncateNote(item.notes);
  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [ownerDraft, setOwnerDraft] = React.useState(item.owner ?? '');
  const [notesDraft, setNotesDraft] = React.useState(item.notes ?? '');

  React.useEffect(() => {
    setOwnerDraft(item.owner ?? '');
    setNotesDraft(item.notes ?? '');
    setSaveError(null);
  }, [item.owner, item.notes]);

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      await Promise.all([
        setControlOwner(frameworkId, item.controlId, ownerDraft, assessmentId),
        setControlNotes(frameworkId, item.controlId, notesDraft, assessmentId),
      ]);
      onSaved();
      setEditing(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Failed to update remediation item.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <a href={item.url} className="font-mono text-sm text-primary hover:underline">
            {item.controlId}
          </a>
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-muted-foreground">Family: {item.family}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge
            variant="outline"
            style={{
              color: STATUS_COLORS[item.status],
              borderColor: STATUS_COLORS[item.status],
            }}
          >
            {STATUS_LABELS[item.status]}
          </Badge>
          {showOwners && (
            item.owner ? (
              <Badge
                variant="secondary"
                style={{
                  backgroundColor: `${OWNER_COLORS[item.owner] ?? '#888888'}20`,
                  color: OWNER_COLORS[item.owner] ?? '#888888',
                }}
              >
                {item.owner}
              </Badge>
            ) : (
              <Badge variant="outline">Unassigned</Badge>
            )
          )}
          {item.needsNotes && (
            <Badge variant="outline">Needs notes</Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{item.assessmentQuestionCount} questions</Badge>
        {item.evidenceItemCount > 0 && (
          <Badge variant="secondary">{item.evidenceItemCount} evidence items</Badge>
        )}
        {item.linkedCmvpModuleCount > 0 && (
          <Badge variant="secondary">{item.linkedCmvpModuleCount} CMVP links</Badge>
        )}
        {item.autoSuggestSource && (
          <Badge variant="outline">From {item.autoSuggestSource}</Badge>
        )}
      </div>

      {showNotes && (
        notePreview ? (
          <p className="text-xs text-muted-foreground leading-relaxed">
            {notePreview}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            No operator notes yet. Capture the implementation plan, blockers, and evidence owner.
          </p>
        )
      )}

      <div className="flex flex-wrap gap-2">
        <QueueActionButton href={buildAssessmentControlHref(assessmentId, item.controlId)}>
          Open in assessment
        </QueueActionButton>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEditing((current) => !current)}
        >
          {editing ? 'Close editor' : 'Update owner and notes'}
        </Button>
      </div>

      {editing && (
        <div className="rounded-lg border border-border/60 bg-background/80 p-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-medium">Owner</span>
              <input
                type="text"
                value={ownerDraft}
                onChange={(event) => setOwnerDraft(event.target.value)}
                placeholder="Assign an owner"
                className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
              />
            </label>
            <div className="rounded-md border border-dashed border-border/70 px-3 py-2 text-xs text-muted-foreground">
              Leave owner blank to keep this item unassigned.
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Implementation notes</span>
            <textarea
              value={notesDraft}
              onChange={(event) => setNotesDraft(event.target.value)}
              placeholder="Capture blockers, remediation steps, owners, and evidence locations..."
              className="min-h-[110px] w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
            />
          </label>

          {saveError && (
            <p className="text-xs text-destructive">{saveError}</p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setOwnerDraft(item.owner ?? '');
                setNotesDraft(item.notes ?? '');
                setSaveError(null);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function AssessmentEvidenceQueueCard({
  assessmentId,
  frameworkId,
  item,
  showEvidenceHighlights,
  showNotes,
  onSaved,
}: {
  assessmentId: string;
  frameworkId: string;
  item: AssessmentEvidenceItem;
  showEvidenceHighlights: boolean;
  showNotes: boolean;
  onSaved: () => void;
}) {
  const notePreview = truncateNote(item.notes);
  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [notesDraft, setNotesDraft] = React.useState(item.notes ?? '');

  React.useEffect(() => {
    setNotesDraft(item.notes ?? '');
    setSaveError(null);
  }, [item.notes]);

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      await setControlNotes(frameworkId, item.controlId, notesDraft, assessmentId);
      onSaved();
      setEditing(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Failed to update evidence item.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <a href={item.url} className="font-mono text-sm text-primary hover:underline">
            {item.controlId}
          </a>
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-muted-foreground">Family: {item.family}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge
            variant="outline"
            style={{
              color: STATUS_COLORS[item.status],
              borderColor: STATUS_COLORS[item.status],
            }}
          >
            {STATUS_LABELS[item.status]}
          </Badge>
          {item.needsNotes && (
            <Badge variant="outline">Needs evidence notes</Badge>
          )}
          {item.application && (
            <Badge variant="secondary">{item.application}</Badge>
          )}
          {item.frequency && (
            <Badge variant="secondary">{item.frequency}</Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{item.assessmentQuestionCount} questions</Badge>
        {item.evidenceItemCount > 0 && (
          <Badge variant="secondary">{item.evidenceItemCount} evidence items</Badge>
        )}
        {item.linkedCmvpModuleCount > 0 && (
          <Badge variant="secondary">{item.linkedCmvpModuleCount} CMVP links</Badge>
        )}
      </div>

      {showNotes && (
        notePreview ? (
          <p className="text-xs text-muted-foreground leading-relaxed">
            {notePreview}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            No evidence notes yet. Capture artifact owners, interview prep, and where proof will come from.
          </p>
        )
      )}

      {showEvidenceHighlights && item.evidenceHighlights.length > 0 && (
        <ul className="space-y-1">
          {item.evidenceHighlights.map((highlight, index) => (
            <li key={`${item.controlId}:${index}`} className="text-xs text-muted-foreground">
              • {highlight}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <QueueActionButton href={buildAssessmentControlHref(assessmentId, item.controlId)}>
          Open in assessment
        </QueueActionButton>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEditing((current) => !current)}
        >
          {editing ? 'Close editor' : 'Update evidence notes'}
        </Button>
      </div>

      {editing && (
        <div className="rounded-lg border border-border/60 bg-background/80 p-3 space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium">Evidence notes</span>
            <textarea
              value={notesDraft}
              onChange={(event) => setNotesDraft(event.target.value)}
              placeholder="Capture expected artifacts, interview prep, owners, and missing documentation..."
              className="min-h-[120px] w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
            />
          </label>

          {saveError && (
            <p className="text-xs text-destructive">{saveError}</p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setNotesDraft(item.notes ?? '');
                setSaveError(null);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save notes'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AIAssessmentOverview({ config }: ComponentProps<'AssessmentOverview'>) {
  const {
    frameworkId,
    assessmentId,
    baseline,
    showStatusBreakdown = true,
    showMetadata = true,
  } = config;
  const { snapshot, loading, error } = useAssessmentSnapshot({
    frameworkId,
    assessmentId,
    baseline,
  });

  if (loading) {
    return <EmptyState message="Loading assessment snapshot..." />;
  }

  if (error) {
    return <ErrorMessage message={error} />;
  }

  if (!snapshot) {
    return <EmptyState message="No matching assessment was found for this framework and baseline." />;
  }

  const framework = getFrameworkConfig(snapshot.frameworkId);
  const gapCount = snapshot.gaps.length;

  return (
    <Card className="bg-card border-border">
      <CardHeader className="gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle>{snapshot.assessment.name}</CardTitle>
            <CardDescription>
              {framework.name} • {getAssessmentLabel(snapshot.frameworkId, snapshot.baseline)}
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-sm">
            {snapshot.score.overallPercentComplete}%
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Overall readiness</p>
            <p className="mt-2 text-3xl font-semibold">{snapshot.score.overallPercentComplete}%</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Weighted implementation across {snapshot.score.totalControls} controls
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Coverage assessed</p>
            <p className="mt-2 text-3xl font-semibold">{snapshot.score.overallPercentAssessed}%</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {snapshot.score.totalControls - snapshot.score.notAssessedCount} controls evaluated
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Open gaps</p>
            <p className="mt-2 text-3xl font-semibold">{gapCount}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Not assessed, not implemented, partial, or planned
            </p>
          </div>
        </div>

        {showMetadata && (
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {snapshot.assessment.systemName && (
              <Badge variant="secondary">System: {snapshot.assessment.systemName}</Badge>
            )}
            {snapshot.assessment.assessorName && (
              <Badge variant="secondary">Assessor: {snapshot.assessment.assessorName}</Badge>
            )}
            <Badge variant="secondary">
              Updated {new Date(snapshot.assessment.updatedAt).toLocaleDateString()}
            </Badge>
          </div>
        )}

        {showStatusBreakdown && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {snapshot.distribution.map(item => (
              <div key={item.status} className="rounded-lg border border-border bg-muted/10 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: STATUS_COLORS[item.status] }}
                    />
                    <span className="text-sm font-medium">{STATUS_LABELS[item.status]}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {item.count} • {item.percent}%
                  </span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${item.percent}%`,
                      backgroundColor: STATUS_COLORS[item.status],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AIAssessmentFamilyBreakdown({ config }: ComponentProps<'AssessmentFamilyBreakdown'>) {
  const { frameworkId, assessmentId, baseline, limit = 12, sortBy = 'readiness' } = config;
  const { snapshot, loading, error } = useAssessmentSnapshot({
    frameworkId,
    assessmentId,
    baseline,
  });

  if (loading) {
    return <EmptyState message="Loading family readiness..." />;
  }

  if (error) {
    return <ErrorMessage message={error} />;
  }

  if (!snapshot) {
    return <EmptyState message="No matching assessment was found for this family breakdown." />;
  }

  const familyScores = [...snapshot.score.familyScores]
    .sort((left, right) => {
      if (sortBy === 'family') {
        return left.family.localeCompare(right.family);
      }
      if (left.percentComplete !== right.percentComplete) {
        return left.percentComplete - right.percentComplete;
      }
      return left.family.localeCompare(right.family);
    })
    .slice(0, limit);

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle>Family readiness breakdown</CardTitle>
        <CardDescription>
          Families with the most remaining work surface first.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {familyScores.map(family => (
          <div key={family.family} className="space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">
                  {family.family} <span className="text-muted-foreground">• {family.familyName}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {family.total - family.notAssessed} assessed of {family.total} total
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold">{family.percentComplete}%</p>
                <p className="text-xs text-muted-foreground">{family.percentAssessed}% assessed</p>
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${family.percentComplete}%` }}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function AIAssessmentGapsList({ config }: ComponentProps<'AssessmentGapsList'>) {
  const {
    frameworkId,
    assessmentId,
    baseline,
    limit = 15,
    groupBy = 'status',
    includeStatuses,
  } = config;
  const { snapshot, loading, error } = useAssessmentSnapshot({
    frameworkId,
    assessmentId,
    baseline,
    includeStatuses,
  });

  if (loading) {
    return <EmptyState message="Loading assessment gaps..." />;
  }

  if (error) {
    return <ErrorMessage message={error} />;
  }

  if (!snapshot) {
    return <EmptyState message="No matching assessment was found for this gaps view." />;
  }

  const gaps = snapshot.gaps.slice(0, limit);
  if (gaps.length === 0) {
    return <EmptyState message="No gaps matched the requested filters." />;
  }

  const groupedGaps = groupAssessmentGaps(gaps, groupBy);

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle>Priority gaps</CardTitle>
        <CardDescription>
          Controls that still need work in {snapshot.assessment.name}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {groupedGaps.map(([group, items]) => (
          <div key={group} className="space-y-3">
            {groupBy !== 'none' && (
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">
                  {groupBy === 'status' ? STATUS_LABELS[group as keyof typeof STATUS_LABELS] : group}
                </h4>
                <span className="text-xs text-muted-foreground">{items.length} controls</span>
              </div>
            )}
            <div className="space-y-2">
              {items.map(gap => (
                <div
                  key={`${gap.controlId}:${gap.status}`}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-muted/10 p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1">
                    <a href={gap.url} className="font-mono text-sm text-primary hover:underline">
                      {gap.controlId}
                    </a>
                    <p className="text-sm font-medium">{gap.title}</p>
                    <p className="text-xs text-muted-foreground">Family: {gap.family}</p>
                  </div>
                  <Badge
                    variant="outline"
                    className="self-start"
                    style={{
                      color: STATUS_COLORS[gap.status],
                      borderColor: STATUS_COLORS[gap.status],
                    }}
                  >
                    {STATUS_LABELS[gap.status]}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        ))}

        {snapshot.gaps.length > gaps.length && (
          <p className="text-xs text-center text-muted-foreground">
            Showing {gaps.length} of {snapshot.gaps.length} matching gaps
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function AIAssessmentRemediationQueue({ config }: ComponentProps<'AssessmentRemediationQueue'>) {
  const {
    frameworkId,
    assessmentId,
    baseline,
    limit = 12,
    groupBy = 'status',
    includeStatuses,
    showOwners = true,
    showNotes = true,
  } = config;
  const { snapshot, loading, error, refresh } = useAssessmentSnapshot({
    frameworkId,
    assessmentId,
    baseline,
    includeStatuses,
  });
  const [bulkOwner, setBulkOwner] = React.useState('');
  const [bulkAssigning, setBulkAssigning] = React.useState(false);
  const [bulkError, setBulkError] = React.useState<string | null>(null);
  const [bulkStatus, setBulkStatus] = React.useState<ImplementationStatus>('planned');
  const [bulkStatusUpdating, setBulkStatusUpdating] = React.useState(false);
  const [bulkStatusError, setBulkStatusError] = React.useState<string | null>(null);
  const [exportState, setExportState] = React.useState<'idle' | 'copied' | 'error'>('idle');
  const [presetState, setPresetState] = React.useState<'idle' | 'saved' | 'error'>('idle');
  const [artifactState, setArtifactState] = React.useState<'idle' | 'exported' | 'error'>('idle');

  if (loading) {
    return <EmptyState message="Loading remediation queue..." />;
  }

  if (error) {
    return <ErrorMessage message={error} />;
  }

  if (!snapshot) {
    return <EmptyState message="No matching assessment was found for this remediation queue." />;
  }

  const items = snapshot.remediationQueue.slice(0, limit);
  if (items.length === 0) {
    return <EmptyState message="No remediation items matched the requested filters." />;
  }

  const groupedItems = groupAssessmentRemediationItems(items, groupBy);
  const queueLabel = `Remediation Queue (${groupBy})`;

  async function handleBulkAssignVisible() {
    setBulkAssigning(true);
    setBulkError(null);
    try {
      await bulkSetControlOwner(
        snapshot.frameworkId,
        items.map((item) => item.controlId),
        bulkOwner,
        snapshot.assessment.id,
      );
      refresh();
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : 'Failed to assign visible remediation items.');
    } finally {
      setBulkAssigning(false);
    }
  }

  async function handleBulkStatusVisible() {
    setBulkStatusUpdating(true);
    setBulkStatusError(null);
    try {
      await bulkSetControlStatus(
        snapshot.frameworkId,
        items.map((item) => item.controlId),
        bulkStatus,
        snapshot.assessment.id,
      );
      refresh();
    } catch (error) {
      setBulkStatusError(error instanceof Error ? error.message : 'Failed to update visible remediation statuses.');
    } finally {
      setBulkStatusUpdating(false);
    }
  }

  async function handleCopyVisible() {
    try {
      await navigator.clipboard.writeText(
        formatRemediationQueueMarkdown(snapshot.assessment.name, queueLabel, items),
      );
      setExportState('copied');
    } catch {
      setExportState('error');
    }
  }

  async function handleSavePreset() {
    try {
      const view = buildAssessmentQueuePresetView(
        `${snapshot.assessment.name} Remediation Queue`,
        `Saved remediation queue preset grouped by ${groupBy} for ${getAssessmentLabel(snapshot.frameworkId, snapshot.baseline)}.`,
        {
          type: 'AssessmentRemediationQueue',
          frameworkId: snapshot.frameworkId,
          assessmentId: snapshot.assessment.id,
          baseline: snapshot.baseline,
          limit,
          groupBy,
          includeStatuses,
          showOwners,
          showNotes,
        },
        snapshot,
      );

      await saveSavedView(
        `Queue preset · ${snapshot.assessment.name} · Remediation`,
        `Saved remediation queue preset grouped by ${groupBy}.`,
        JSON.stringify(view),
        {
          source: 'assessment',
          frameworkId: snapshot.frameworkId,
          assessmentId: snapshot.assessment.id,
          baseline: snapshot.baseline,
          systemName: snapshot.assessment.systemName,
        },
      );
      setPresetState('saved');
    } catch {
      setPresetState('error');
    }
  }

  async function handleExportArtifact() {
    try {
      const project = await getActiveProject();
      const framework = getFrameworkConfig(snapshot.frameworkId);
      const artifact = buildQueueProjectArtifactMarkdown({
        projectName: project?.name ?? 'General',
        assessmentName: snapshot.assessment.name,
        frameworkName: framework.name,
        baselineLabel: getAssessmentLabel(snapshot.frameworkId, snapshot.baseline),
        queueLabel,
        visibleCount: items.length,
        systemName: snapshot.assessment.systemName,
        queueMarkdown: formatRemediationQueueMarkdown(snapshot.assessment.name, queueLabel, items),
      });

      downloadTextFile(
        artifact,
        `${slugifyLabel(project?.name ?? 'general')}-${slugifyLabel(snapshot.assessment.name)}-remediation-artifact.md`,
      );
      setArtifactState('exported');
    } catch {
      setArtifactState('error');
    }
  }

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle>Remediation queue</CardTitle>
        <CardDescription>
          Action-oriented controls that still need implementation, assignment, or stronger notes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="rounded-lg border border-border/60 bg-background/70 p-3 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium">Bulk owner assignment</p>
              <p className="text-xs text-muted-foreground">
                Assign the {items.length} visible remediation items in one shot. Leave blank to clear owners.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyVisible()}>
                {exportState === 'copied' ? 'Copied markdown' : exportState === 'error' ? 'Copy failed' : 'Copy visible'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleExportArtifact()}>
                {artifactState === 'exported' ? 'Artifact exported' : artifactState === 'error' ? 'Export failed' : 'Export artifact'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleSavePreset()}>
                {presetState === 'saved' ? 'Preset saved' : presetState === 'error' ? 'Save failed' : 'Save preset'}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 md:flex-row">
            <input
              type="text"
              value={bulkOwner}
              onChange={(event) => setBulkOwner(event.target.value)}
              placeholder="Owner for visible controls"
              className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => void handleBulkAssignVisible()}
              disabled={bulkAssigning}
            >
              {bulkAssigning ? 'Applying...' : 'Assign visible'}
            </Button>
          </div>

          <div className="flex flex-col gap-2 md:flex-row">
            <select
              value={bulkStatus}
              onChange={(event) => setBulkStatus(event.target.value as ImplementationStatus)}
              className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
            >
              {IMPLEMENTATION_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleBulkStatusVisible()}
              disabled={bulkStatusUpdating}
            >
              {bulkStatusUpdating ? 'Updating...' : 'Apply status'}
            </Button>
          </div>

          {bulkError && (
            <p className="text-xs text-destructive">{bulkError}</p>
          )}
          {bulkStatusError && (
            <p className="text-xs text-destructive">{bulkStatusError}</p>
          )}
        </div>

        {groupedItems.map(([group, groupItems]) => (
          <div key={group} className="space-y-3">
            {groupBy !== 'none' && (
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">
                  {groupBy === 'status' ? STATUS_LABELS[group as keyof typeof STATUS_LABELS] : group}
                </h4>
                <span className="text-xs text-muted-foreground">{groupItems.length} controls</span>
              </div>
            )}
            <div className="space-y-2">
              {groupItems.map(item => (
                <AssessmentRemediationQueueCard
                  key={`${item.controlId}:${item.status}`}
                  assessmentId={snapshot.assessment.id}
                  frameworkId={snapshot.frameworkId}
                  item={item}
                  showOwners={showOwners}
                  showNotes={showNotes}
                  onSaved={refresh}
                />
              ))}
            </div>
          </div>
        ))}

        {snapshot.remediationQueue.length > items.length && (
          <p className="text-xs text-center text-muted-foreground">
            Showing {items.length} of {snapshot.remediationQueue.length} remediation items
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function AIAssessmentEvidenceQueue({ config }: ComponentProps<'AssessmentEvidenceQueue'>) {
  const {
    frameworkId,
    assessmentId,
    baseline,
    limit = 12,
    groupBy = 'status',
    includeStatuses,
    showEvidenceHighlights = true,
    showNotes = true,
  } = config;
  const { snapshot, loading, error, refresh } = useAssessmentSnapshot({
    frameworkId,
    assessmentId,
    baseline,
    includeStatuses,
  });
  const [templateDraft, setTemplateDraft] = React.useState('');
  const [templateMode, setTemplateMode] = React.useState<'append' | 'replace'>('append');
  const [templating, setTemplating] = React.useState(false);
  const [templateError, setTemplateError] = React.useState<string | null>(null);
  const [bulkStatus, setBulkStatus] = React.useState<ImplementationStatus>('planned');
  const [bulkStatusUpdating, setBulkStatusUpdating] = React.useState(false);
  const [bulkStatusError, setBulkStatusError] = React.useState<string | null>(null);
  const [exportState, setExportState] = React.useState<'idle' | 'copied' | 'error'>('idle');
  const [presetState, setPresetState] = React.useState<'idle' | 'saved' | 'error'>('idle');
  const [artifactState, setArtifactState] = React.useState<'idle' | 'exported' | 'error'>('idle');

  if (loading) {
    return <EmptyState message="Loading evidence queue..." />;
  }

  if (error) {
    return <ErrorMessage message={error} />;
  }

  if (!snapshot) {
    return <EmptyState message="No matching assessment was found for this evidence queue." />;
  }

  const items = snapshot.evidenceQueue.slice(0, limit);
  if (items.length === 0) {
    return <EmptyState message="No evidence items matched the requested filters." />;
  }

  const groupedItems = groupAssessmentEvidenceItems(items, groupBy);
  const queueLabel = `Evidence Queue (${groupBy})`;

  async function handleApplyTemplate() {
    setTemplating(true);
    setTemplateError(null);
    try {
      await bulkApplyControlNotesTemplate(
        snapshot.frameworkId,
        items.map((item) => item.controlId),
        templateDraft,
        { mode: templateMode },
        snapshot.assessment.id,
      );
      refresh();
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : 'Failed to apply the evidence template.');
    } finally {
      setTemplating(false);
    }
  }

  async function handleBulkStatusVisible() {
    setBulkStatusUpdating(true);
    setBulkStatusError(null);
    try {
      await bulkSetControlStatus(
        snapshot.frameworkId,
        items.map((item) => item.controlId),
        bulkStatus,
        snapshot.assessment.id,
      );
      refresh();
    } catch (error) {
      setBulkStatusError(error instanceof Error ? error.message : 'Failed to update visible evidence statuses.');
    } finally {
      setBulkStatusUpdating(false);
    }
  }

  async function handleCopyVisible() {
    try {
      await navigator.clipboard.writeText(
        formatEvidenceQueueMarkdown(snapshot.assessment.name, queueLabel, items),
      );
      setExportState('copied');
    } catch {
      setExportState('error');
    }
  }

  async function handleSavePreset() {
    try {
      const view = buildAssessmentQueuePresetView(
        `${snapshot.assessment.name} Evidence Queue`,
        `Saved evidence queue preset grouped by ${groupBy} for ${getAssessmentLabel(snapshot.frameworkId, snapshot.baseline)}.`,
        {
          type: 'AssessmentEvidenceQueue',
          frameworkId: snapshot.frameworkId,
          assessmentId: snapshot.assessment.id,
          baseline: snapshot.baseline,
          limit,
          groupBy,
          includeStatuses,
          showEvidenceHighlights,
          showNotes,
        },
        snapshot,
      );

      await saveSavedView(
        `Queue preset · ${snapshot.assessment.name} · Evidence`,
        `Saved evidence queue preset grouped by ${groupBy}.`,
        JSON.stringify(view),
        {
          source: 'assessment',
          frameworkId: snapshot.frameworkId,
          assessmentId: snapshot.assessment.id,
          baseline: snapshot.baseline,
          systemName: snapshot.assessment.systemName,
        },
      );
      setPresetState('saved');
    } catch {
      setPresetState('error');
    }
  }

  async function handleExportArtifact() {
    try {
      const project = await getActiveProject();
      const framework = getFrameworkConfig(snapshot.frameworkId);
      const artifact = buildQueueProjectArtifactMarkdown({
        projectName: project?.name ?? 'General',
        assessmentName: snapshot.assessment.name,
        frameworkName: framework.name,
        baselineLabel: getAssessmentLabel(snapshot.frameworkId, snapshot.baseline),
        queueLabel,
        visibleCount: items.length,
        systemName: snapshot.assessment.systemName,
        queueMarkdown: formatEvidenceQueueMarkdown(snapshot.assessment.name, queueLabel, items),
      });

      downloadTextFile(
        artifact,
        `${slugifyLabel(project?.name ?? 'general')}-${slugifyLabel(snapshot.assessment.name)}-evidence-artifact.md`,
      );
      setArtifactState('exported');
    } catch {
      setArtifactState('error');
    }
  }

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle>Evidence queue</CardTitle>
        <CardDescription>
          Interview topics, evidence hints, and controls that still need supporting notes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="rounded-lg border border-border/60 bg-background/70 p-3 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium">Bulk evidence note template</p>
              <p className="text-xs text-muted-foreground">
                Stamp a reusable evidence template across the {items.length} visible controls in this queue.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyVisible()}>
                {exportState === 'copied' ? 'Copied markdown' : exportState === 'error' ? 'Copy failed' : 'Copy visible'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleExportArtifact()}>
                {artifactState === 'exported' ? 'Artifact exported' : artifactState === 'error' ? 'Export failed' : 'Export artifact'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleSavePreset()}>
                {presetState === 'saved' ? 'Preset saved' : presetState === 'error' ? 'Save failed' : 'Save preset'}
              </Button>
            </div>
          </div>

          <textarea
            value={templateDraft}
            onChange={(event) => setTemplateDraft(event.target.value)}
            placeholder="Evidence request template, owner prompt, interview checklist, or documentation stub..."
            className="min-h-[110px] w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <Button
                type="button"
                size="sm"
                variant={templateMode === 'append' ? 'default' : 'outline'}
                onClick={() => setTemplateMode('append')}
              >
                Append template
              </Button>
              <Button
                type="button"
                size="sm"
                variant={templateMode === 'replace' ? 'default' : 'outline'}
                onClick={() => setTemplateMode('replace')}
              >
                Replace notes
              </Button>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={() => void handleApplyTemplate()}
              disabled={templating || !templateDraft.trim()}
            >
              {templating ? 'Applying...' : 'Apply to visible'}
            </Button>
          </div>

          <div className="flex flex-col gap-2 md:flex-row">
            <select
              value={bulkStatus}
              onChange={(event) => setBulkStatus(event.target.value as ImplementationStatus)}
              className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm"
            >
              {IMPLEMENTATION_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleBulkStatusVisible()}
              disabled={bulkStatusUpdating}
            >
              {bulkStatusUpdating ? 'Updating...' : 'Apply status'}
            </Button>
          </div>

          {templateError && (
            <p className="text-xs text-destructive">{templateError}</p>
          )}
          {bulkStatusError && (
            <p className="text-xs text-destructive">{bulkStatusError}</p>
          )}
        </div>

        {groupedItems.map(([group, groupItems]) => (
          <div key={group} className="space-y-3">
            {groupBy !== 'none' && (
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">
                  {groupBy === 'status' ? STATUS_LABELS[group as keyof typeof STATUS_LABELS] : group}
                </h4>
                <span className="text-xs text-muted-foreground">{groupItems.length} controls</span>
              </div>
            )}
            <div className="space-y-2">
              {groupItems.map(item => (
                <AssessmentEvidenceQueueCard
                  key={`${item.controlId}:${item.status}`}
                  assessmentId={snapshot.assessment.id}
                  frameworkId={snapshot.frameworkId}
                  item={item}
                  showEvidenceHighlights={showEvidenceHighlights}
                  showNotes={showNotes}
                  onSaved={refresh}
                />
              ))}
            </div>
          </div>
        ))}

        {snapshot.evidenceQueue.length > items.length && (
          <p className="text-xs text-center text-muted-foreground">
            Showing {items.length} of {snapshot.evidenceQueue.length} evidence items
          </p>
        )}
      </CardContent>
    </Card>
  );
}
