/**
 * CrosswalkAutoFill — UI for adding crosswalk sources and applying suggestions.
 *
 * Explicit wizard state machine:
 * select -> previewing -> preview -> applying -> applied (or error)
 */

import { useState, useMemo, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getDb, STATUS_COLORS, STATUS_LABELS } from '@/lib/db';
import type { Assessment } from '@/lib/db';
import { getAllControlStatuses } from '@/lib/storage/assessment-store';
import {
  CROSSWALK_SOURCE_FRAMEWORKS,
  getAvailableCrosswalkSourceFrameworks,
  generateAutoFillSummary,
  previewAutoFillCount,
  type AutoFillSummary,
} from '@/lib/assessment-crosswalk';
import { isFedRampBaseline, type FedRampBaseline } from '@/lib/assessment-scoring';

type ComplianceLevel = 'full' | 'partial';

type CrosswalkWizardState =
  | { step: 'select'; frameworkId: string; complianceLevel: ComplianceLevel; error: string | null }
  | { step: 'previewing'; frameworkId: string; complianceLevel: ComplianceLevel }
  | { step: 'preview'; frameworkId: string; complianceLevel: ComplianceLevel; summary: AutoFillSummary; error: string | null }
  | { step: 'applying'; frameworkId: string; complianceLevel: ComplianceLevel; summary: AutoFillSummary }
  | { step: 'applied'; summary: AutoFillSummary };

export function CrosswalkAutoFill({
  assessment,
  onClose,
  onApplied,
}: {
  assessment: Assessment;
  onClose: () => void;
  onApplied: () => void;
}) {
  const rawBaseline = assessment.targetBaseline || 'moderate';
  const baselineSupported = isFedRampBaseline(rawBaseline);
  const baseline: FedRampBaseline = baselineSupported ? rawBaseline : 'moderate';
  const existingSources = assessment.crosswalkSources || [];

  const [wizard, setWizard] = useState<CrosswalkWizardState>({
    step: 'select',
    frameworkId: '',
    complianceLevel: 'full',
    error: null,
  });
  const mountedRef = useRef(false);
  const opIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opIdRef.current += 1;
    };
  }, []);

  const sourceFrameworks = useMemo(() => getAvailableCrosswalkSourceFrameworks(), []);

  const previewCounts = useMemo(() => {
    if (!baselineSupported) return {};
    const counts: Record<string, number> = {};
    for (const fw of sourceFrameworks) {
      if (existingSources.some(s => s.frameworkId === fw.id)) continue;
      counts[fw.id] = previewAutoFillCount(fw.id, baseline);
    }
    return counts;
  }, [baseline, baselineSupported, existingSources, sourceFrameworks]);

  const availableFrameworks = useMemo(() => {
    return sourceFrameworks.filter(
      fw => !existingSources.some(s => s.frameworkId === fw.id)
    );
  }, [existingSources, sourceFrameworks]);

  async function handlePreview() {
    if (wizard.step !== 'select' || !wizard.frameworkId) return;
    const { frameworkId, complianceLevel } = wizard;
    const opId = ++opIdRef.current;

    setWizard({ step: 'previewing', frameworkId, complianceLevel });

    try {
      const statusMap = await getAllControlStatuses(assessment.id);
      if (!mountedRef.current || opIdRef.current !== opId) return;
      const result = generateAutoFillSummary(
        frameworkId,
        complianceLevel,
        statusMap,
        baseline,
      );
      setWizard({ step: 'preview', frameworkId, complianceLevel, summary: result, error: null });
    } catch (err) {
      if (!mountedRef.current || opIdRef.current !== opId) return;
      setWizard({
        step: 'select',
        frameworkId,
        complianceLevel,
        error: err instanceof Error ? err.message : 'Failed to preview crosswalk suggestions.',
      });
    }
  }

  async function handleApplyAll() {
    if (wizard.step !== 'preview' || wizard.summary.suggestions.length === 0) return;
    const { frameworkId, complianceLevel, summary } = wizard;
    const opId = ++opIdRef.current;

    setWizard({ step: 'applying', frameworkId, complianceLevel, summary });

    try {
      const db = await getDb();
      const now = Date.now();

      await db.transaction('rw', [db.controlStatuses, db.assessments], async () => {
        for (const s of summary.suggestions) {
          const id = `${assessment.id}:fedramp-rev5:${s.fedrampControlId}`;
          const existing = await db.controlStatuses.get(id);
          await db.controlStatuses.put({
            id,
            assessmentId: assessment.id,
            frameworkId: 'fedramp-rev5',
            controlId: s.fedrampControlId,
            status: s.suggestedStatus,
            owner: existing?.owner,
            notes: existing?.notes,
            autoSuggested: true,
            autoSuggestSource: `${s.sourceFrameworkId}:${s.sourceControlIds.slice(0, 3).join(',')}`,
            confidence: s.confidence,
            updatedAt: now,
          });
        }

        const latestAssessment = await db.assessments.get(assessment.id);
        const currentSources = latestAssessment?.crosswalkSources || existingSources;
        const alreadyRecorded = currentSources.some((src) => src.frameworkId === frameworkId);
        const newSources = alreadyRecorded
          ? currentSources
          : [...currentSources, { frameworkId, complianceLevel }];

        await db.assessments.update(assessment.id, {
          crosswalkSources: newSources,
          updatedAt: now,
        });
      });

      if (!mountedRef.current || opIdRef.current !== opId) return;
      setWizard({ step: 'applied', summary });
      onApplied();
    } catch (err) {
      if (!mountedRef.current || opIdRef.current !== opId) return;
      setWizard({
        step: 'preview',
        frameworkId,
        complianceLevel,
        summary,
        error: err instanceof Error ? err.message : 'Failed to apply crosswalk suggestions.',
      });
    }
  }

  if (!baselineSupported) {
    return (
      <Card className="border-blue-500/30">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Crosswalk Auto-Fill</CardTitle>
            <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Crosswalk auto-fill is available only for FedRAMP Rev 5 baselines (Low, Moderate, High, LI-SaaS).
          </p>
        </CardContent>
      </Card>
    );
  }

  const isBusy = wizard.step === 'previewing' || wizard.step === 'applying';

  return (
    <Card className="border-blue-500/30">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base">Crosswalk Auto-Fill</CardTitle>
            <CardDescription>
              Import compliance from other frameworks to pre-fill FedRAMP controls
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isBusy}>Close</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {existingSources.length > 0 && (
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-1">Active Sources</div>
            <div className="flex flex-wrap gap-1">
              {existingSources.map(s => {
                const name = CROSSWALK_SOURCE_FRAMEWORKS.find(f => f.id === s.frameworkId)?.name || s.frameworkId;
                return (
                  <Badge key={s.frameworkId} variant="secondary">
                    {name} ({s.complianceLevel})
                  </Badge>
                );
              })}
            </div>
          </div>
        )}

        {(wizard.step === 'select' || wizard.step === 'preview') && wizard.error && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {wizard.error}
          </div>
        )}

        {wizard.step === 'applied' ? (
          <div className="p-4 rounded-lg bg-green-500/10 border border-green-500/20 text-center">
            <div className="text-sm font-medium text-green-600 dark:text-green-400">
              Applied {wizard.summary.totalSuggestions} suggestions from {wizard.summary.sourceFrameworkName}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Review the suggested statuses in the control list and promote to "Implemented" after verifying FedRAMP-specific parameters.
            </div>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() =>
                setWizard({ step: 'select', frameworkId: '', complianceLevel: 'full', error: null })
              }
            >
              Add Another Source
            </Button>
          </div>
        ) : wizard.step === 'preview' || wizard.step === 'applying' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">{wizard.summary.sourceFrameworkName}</div>
                <div className="text-xs text-muted-foreground">
                  {wizard.summary.totalSuggestions} controls can be auto-filled
                  ({wizard.summary.complianceLevel} compliance)
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={wizard.step === 'applying'}
                  onClick={() =>
                    setWizard({
                      step: 'select',
                      frameworkId: wizard.frameworkId,
                      complianceLevel: wizard.complianceLevel,
                      error: null,
                    })
                  }
                >
                  Back
                </Button>
                <Button
                  size="sm"
                  onClick={() => void handleApplyAll()}
                  disabled={wizard.step === 'applying' || wizard.summary.totalSuggestions === 0}
                >
                  {wizard.step === 'applying'
                    ? 'Applying...'
                    : `Apply All ${wizard.summary.totalSuggestions} Suggestions`}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'High', count: wizard.summary.highConfidence, color: '#a6da95' },
                { label: 'Medium', count: wizard.summary.mediumConfidence, color: '#eed49f' },
                { label: 'Low', count: wizard.summary.lowConfidence, color: '#f5a97f' },
              ].map(c => (
                <div key={c.label} className="p-2 rounded border text-center">
                  <div className="text-lg font-mono font-bold" style={{ color: c.color }}>
                    {c.count}
                  </div>
                  <div className="text-xs text-muted-foreground">{c.label} confidence</div>
                </div>
              ))}
            </div>

            <div className="max-h-64 overflow-y-auto border rounded divide-y">
              {wizard.summary.suggestions.slice(0, 50).map(s => (
                <div key={s.fedrampControlId} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <span className="font-mono w-14 shrink-0">{s.fedrampControlId}</span>
                  <Badge
                    variant="outline"
                    className="text-[11px] shrink-0"
                    style={{ borderColor: STATUS_COLORS[s.suggestedStatus] + '60' }}
                  >
                    {STATUS_LABELS[s.suggestedStatus]}
                  </Badge>
                  <span
                    className="shrink-0 px-1 rounded text-[11px]"
                    style={{
                      backgroundColor: s.confidence === 'high' ? '#a6da9520' : s.confidence === 'medium' ? '#eed49f20' : '#f5a97f20',
                      color: s.confidence === 'high' ? '#a6da95' : s.confidence === 'medium' ? '#eed49f' : '#f5a97f',
                    }}
                  >
                    {s.confidence}
                  </span>
                  <span className="text-muted-foreground truncate">{s.reason}</span>
                </div>
              ))}
              {wizard.summary.suggestions.length > 50 && (
                <div className="px-3 py-2 text-xs text-muted-foreground text-center">
                  +{wizard.summary.suggestions.length - 50} more
                </div>
              )}
            </div>

            <div className="text-xs text-muted-foreground p-2 rounded bg-amber-500/5 border border-amber-500/20">
              <strong>Note:</strong> Auto-fill never suggests "Implemented." FedRAMP has parameter-specific requirements
              that other frameworks don't cover. Review each suggestion and manually promote to "Implemented" after
              verifying FedRAMP parameters.
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {availableFrameworks.length === 0 ? (
              <div className="text-sm text-muted-foreground text-center py-4">
                All available crosswalk sources have been added.
              </div>
            ) : (
              <>
                <div className="text-xs text-muted-foreground">
                  Select a framework you're already compliant with. We'll traverse built-in NIST
                  alignments (and any local crosswalk overlays you load into{' '}
                  <code>src/data/local/crosswalks/</code> for SOC 2, PCI DSS, ISO 27001, CIS, or CJIS)
                  to suggest matching FedRAMP controls.
                </div>
                <div className="grid gap-2">
                  {availableFrameworks.map(fw => (
                    <button
                      key={fw.id}
                      type="button"
                      disabled={wizard.step === 'previewing'}
                      onClick={() =>
                        setWizard({
                          step: 'select',
                          frameworkId: fw.id,
                          complianceLevel: wizard.complianceLevel,
                          error: null,
                        })
                      }
                      className={`
                        flex items-center justify-between px-3 py-2 rounded-lg border text-sm text-left transition-colors
                        ${wizard.frameworkId === fw.id
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-primary/30'
                        }
                      `}
                    >
                      <span>{fw.name}</span>
                      <span className="text-xs text-muted-foreground font-mono">
                        ~{previewCounts[fw.id] || 0} controls
                      </span>
                    </button>
                  ))}
                </div>

                {wizard.frameworkId && (
                  <div className="flex items-center gap-3 pt-2">
                    <label className="text-sm">Compliance Level:</label>
                    <select
                      value={wizard.complianceLevel}
                      disabled={wizard.step === 'previewing'}
                      onChange={e =>
                        setWizard({
                          step: 'select',
                          frameworkId: wizard.frameworkId,
                          complianceLevel: e.target.value as ComplianceLevel,
                          error: null,
                        })
                      }
                      className="px-2 py-1 rounded border bg-background text-sm"
                    >
                      <option value="full">Fully Compliant → suggest "Partial"</option>
                      <option value="partial">Partially Compliant → suggest "Planned"</option>
                    </select>
                    <Button
                      size="sm"
                      disabled={wizard.step === 'previewing'}
                      onClick={() => void handlePreview()}
                    >
                      {wizard.step === 'previewing' ? 'Loading Preview...' : 'Preview Suggestions'}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
