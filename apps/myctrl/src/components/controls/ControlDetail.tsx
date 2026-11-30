import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { OnThisPageToc } from '@/components/docs/OnThisPageToc';
import { PageActionBar } from '@/components/docs/PageActionBar';
import { CloudImplementation } from './CloudImplementation';
import { FormattedDescription } from './FormattedDescription';
import { frameworkLabel } from '@/lib/framework-label';
import { slugifyControlId as slugify } from '@/lib/slugify';
import type { ControlNeighbors, CrossFrameworkMapping } from '@/lib/client-framework-data';
import { ControlNavFooter } from './ControlNavFooter';
import {
  getNavigationScope,
  setNavigationScope,
  getParameterOverrideEnabled,
  setParameterOverrideEnabled,
} from '@/lib/storage/settings-store';
import { substituteParameters, getBestBaselineParams } from '@/lib/fedramp-param-substitution';
import type { CloudImplementation as CloudImplementationType } from '@/data/cloud-implementations';
import type { Control } from '@/data/types';
import type { KsiDetailData } from '@/data/ksi-detail-data';
import {
  isNistControl,
  isPciControl,
  isFedRampKSIControl,
  isFedRAMPControl,
  isDoDSRGControl,
} from '@/data/types';
import { FrameworkSections, FrameworkHeaderBadges, CrosswalkMappings } from './sections';
import { ControlSection, SectionHeading } from './sections/ControlSection';
import { KubernetesGuidanceSection, KubernetesExamplesSection } from './sections/shared';

interface RelevantTechnology {
  id: string;
  name: string;
  path: string;
}

interface FrameworkDetailMeta {
  name: string;
  familyLabel: string;
  basePath: string;
  isTBD?: boolean;
}

interface ControlDetailProps {
  control: Control;
  ksiReferences?: KsiDetailData;
  frameworkId: string;
  frameworkMeta?: FrameworkDetailMeta;
  neighbors?: ControlNeighbors;
  familyName?: string;
  crosswalkMappings?: CrossFrameworkMapping[];
  loadedFrameworkIds?: string[];
  cloudImplementation?: CloudImplementationType;
  relevantTechnologies?: RelevantTechnology[];
}

export function ControlDetail({
  control,
  ksiReferences,
  frameworkId,
  frameworkMeta,
  neighbors,
  familyName,
  crosswalkMappings,
  loadedFrameworkIds,
  cloudImplementation,
  relevantTechnologies,
}: ControlDetailProps) {
  const frameworkName = frameworkMeta?.name ?? frameworkLabel(frameworkId);
  const familyLabel = frameworkMeta?.familyLabel ?? 'Family';
  const basePath = frameworkMeta?.basePath ?? '/frameworks';
  const isTBD = Boolean(frameworkMeta?.isTBD);

  // Swipe navigation — scope is shared with ControlNavFooter
  const [navScope, setNavScope] = useState<'all' | 'family'>('all');
  const navScopeDirtyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getNavigationScope()
      .then((scope) => {
        if (!cancelled && !navScopeDirtyRef.current) {
          setNavScope(scope);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleScopeChange = (newScope: 'all' | 'family') => {
    navScopeDirtyRef.current = true;
    setNavScope(newScope);
    void setNavigationScope(newScope);
  };

  // FedRAMP parameter override toggle
  const [paramOverride, setParamOverride] = useState(false);
  const paramOverrideDirtyRef = useRef(false);
  const isFedRamp = isFedRAMPControl(control);

  useEffect(() => {
    if (!isFedRamp) return;
    let cancelled = false;
    getParameterOverrideEnabled()
      .then((enabled) => {
        if (!cancelled && !paramOverrideDirtyRef.current) {
          setParamOverride(enabled);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isFedRamp]);

  const handleParamOverrideChange = (enabled: boolean) => {
    paramOverrideDirtyRef.current = true;
    setParamOverride(enabled);
    void setParameterOverrideEnabled(enabled);
  };

  const prevUrl = neighbors
    ? (navScope === 'family' ? neighbors.prevFamily?.url : neighbors.prev?.url) ?? null
    : null;
  const nextUrl = neighbors
    ? (navScope === 'family' ? neighbors.nextFamily?.url : neighbors.next?.url) ?? null
    : null;

  const getControlMarkdown = useCallback(async () => {
    const { controlToMarkdown } = await import('@/lib/control-markdown');
    return controlToMarkdown({
      control,
      frameworkName,
      frameworkId,
      familyName,
      basePath,
      crosswalkMappings,
      cloudImplementation,
      relevantTechnologies,
    });
  }, [
    basePath,
    cloudImplementation,
    frameworkName,
    control,
    crosswalkMappings,
    familyName,
    frameworkId,
    relevantTechnologies,
  ]);

  const initialTocItems = useMemo(() => {
    const items: Array<{ id: string; label: string }> = [
      { id: 'description', label: 'Description' },
    ];
    if (crosswalkMappings && crosswalkMappings.length > 0) {
      items.push({ id: 'crosswalk-mappings', label: 'Crosswalks' });
    }
    if (
      (isNistControl(control) || isFedRAMPControl(control) || isDoDSRGControl(control)) &&
      cloudImplementation
    ) {
      items.push({ id: 'programmatic-queries', label: 'Programmatic Queries' });
    }
    if (relevantTechnologies && relevantTechnologies.length > 0) {
      items.push({ id: 'relevant-technologies', label: 'Playbooks' });
    }
    if (control.related_controls && control.related_controls.length > 0) {
      items.push({ id: 'related-controls', label: 'Related Controls' });
    }
    if (control.assessment_questions && control.assessment_questions.length > 0) {
      items.push({
        id: 'assessment-topics',
        label: isFedRampKSIControl(control) ? '20x Assessment' : 'Assessment Topics',
      });
    }
    return items;
  }, [cloudImplementation, control, crosswalkMappings, relevantTechnologies]);

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_13.5rem] xl:gap-10 items-start">
      <article
        data-toc-container
        className="min-w-0 space-y-7"
      >
        {/* Header */}
        <header className="space-y-3.5">
          <nav className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
            <a href="/" className="hover:text-foreground transition-colors">Home</a>
            <span>/</span>
            <a href={`${basePath}/${frameworkId}`} className="hover:text-foreground transition-colors">
              {frameworkName}
            </a>
            <span>/</span>
            <a
              href={
                basePath === '/risk-lists'
                  ? `${basePath}/${frameworkId}#${control.family.toLowerCase()}`
                  : `${basePath}/${frameworkId}/family/${control.family.toLowerCase()}`
              }
              className="hover:text-foreground transition-colors"
            >
              {control.family} — {familyName || control.family}
            </a>
            <span>/</span>
            {isPciControl(control) && control.section && (
              <>
                <span className="font-mono text-muted-foreground">
                  {control.section}
                </span>
                <span>/</span>
              </>
            )}
            <span className="font-mono text-primary">{control.control_id}</span>
          </nav>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
            <span className="font-mono text-primary">{control.control_id}</span>
            <span className="mx-2.5 text-muted-foreground/50 font-normal">—</span>
            <span>{control.title}</span>
          </h1>

          <FrameworkHeaderBadges control={control} />

          <PageActionBar
            pageTitle={`${control.control_id} — ${control.title}`}
            frameworkId={frameworkId}
            controlSlug={slugify(control.control_id)}
            controlTitle={control.title}
            getMarkdown={getControlMarkdown}
            markdownUrl={!isTBD ? `${basePath}/${frameworkId}/${slugify(control.control_id)}.md` : undefined}
            showCopyPermalink={true}
            showVoice
          />

          <div className="xl:hidden pt-1">
            <OnThisPageToc
              variant="mobile"
              initialItems={initialTocItems}
              containerSelector="[data-toc-container]"
              resetKey={control.control_id}
            />
          </div>
        </header>

        {/* Customized Approach Objective (PCI-DSS only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="pre-description" />

        {/* Description */}
        <section
          id="description"
          data-toc-label="Description"
          className="scroll-mt-32 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <SectionHeading>
              {frameworkId === 'pci-dss-v4' ? 'Requirement Description' : 'Control Description'}
            </SectionHeading>
            {isFedRAMPControl(control) && (() => {
              const bestBaseline = getBestBaselineParams(control.baselines);
              if (!bestBaseline) return null;
              return (
                <label className="flex items-center gap-2 cursor-pointer select-none shrink-0">
                  <span className="text-xs text-muted-foreground hidden sm:inline">Apply FedRAMP parameters</span>
                  <span className="text-xs text-muted-foreground sm:hidden">FedRAMP params</span>
                  <button
                    role="switch"
                    aria-checked={paramOverride}
                    onClick={() => handleParamOverrideChange(!paramOverride)}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                      paramOverride
                        ? 'bg-emerald-500'
                        : 'bg-muted-foreground/30'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        paramOverride ? 'translate-x-[18px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </label>
              );
            })()}
          </div>
          {(() => {
            if (paramOverride && isFedRAMPControl(control)) {
              const bestBaseline = getBestBaselineParams(control.baselines);
              if (bestBaseline) {
                const substituted = substituteParameters(
                  control.description,
                  bestBaseline.params,
                  control.control_id,
                );
                return (
                  <>
                    <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                      Showing {bestBaseline.level} baseline parameter values
                    </div>
                    <FormattedDescription description={substituted} />
                  </>
                );
              }
            }
            return <FormattedDescription description={control.description} />;
          })()}
        </section>

        {/* Defined Terms (FedRAMP 20x KSI only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-description" ksiReferences={ksiReferences} />

        {/* Framework-specific sections (guidance, baseline tabs, discussions, ...) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="main" />

        {/* NIST/DoD/FedRAMP Kubernetes Implementation Guidance (preferred) */}
        {(isNistControl(control) || isDoDSRGControl(control) || isFedRAMPControl(control)) &&
         'kubernetes_guidance' in control &&
         control.kubernetes_guidance && (
          <ControlSection
            id="kubernetes-guidance"
            tocLabel="Kubernetes"
            title="Kubernetes Implementation Guidance"
          >
            <KubernetesGuidanceSection guidance={control.kubernetes_guidance} />
          </ControlSection>
        )}

        {/* NIST/DoD/FedRAMP Kubernetes Implementation Examples (legacy fallback) */}
        {(isNistControl(control) || isDoDSRGControl(control) || isFedRAMPControl(control)) &&
         !('kubernetes_guidance' in control && control.kubernetes_guidance) &&
         'kubernetes_examples' in control &&
         control.kubernetes_examples &&
         control.kubernetes_examples.length > 0 && (
          <ControlSection
            id="kubernetes-examples"
            tocLabel="Kubernetes"
            title="Kubernetes Implementation Examples"
          >
            <KubernetesExamplesSection examples={control.kubernetes_examples} />
          </ControlSection>
        )}

        {/* SSDF references, OWASP sections, NIST enhancements */}
        <FrameworkSections control={control} frameworkId={frameworkId} basePath={basePath} slot="after-kubernetes" />

        {/* Cross-Framework Mappings */}
        <CrosswalkMappings
          control={control}
          frameworkId={frameworkId}
          initialMappings={crosswalkMappings}
          loadedFrameworkIds={loadedFrameworkIds}
        />

        {/* Informative References (NIST CSF 2.0 only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-crosswalk" />

        {/* Cloud Implementation / Programmatic Queries (NIST, FedRAMP Rev 5, DoD SRG) */}
        {(isNistControl(control) || isFedRAMPControl(control) || isDoDSRGControl(control)) &&
          cloudImplementation && (
            <CloudImplementation implementation={cloudImplementation} />
          )}

        {/* Adobe CCF sections */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-cloud" />

        {/* Relevant Technologies */}
        {relevantTechnologies && relevantTechnologies.length > 0 && (
          <ControlSection
            id="relevant-technologies"
            tocLabel="Playbooks"
            title="Relevant Technologies"
          >
            <p className="text-sm text-muted-foreground">
              Technology-specific playbooks with authoritative sources and verification commands.
            </p>
            <div className="flex flex-wrap gap-2">
              {relevantTechnologies.map((tech) => (
                <a
                  key={tech.id}
                  href={tech.path}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-border/70 bg-card/40 hover:bg-muted/50 hover:border-primary/50 transition-colors"
                >
                  <span className="text-sm font-medium">{tech.name}</span>
                  <svg
                    className="w-3.5 h-3.5 text-muted-foreground"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                  </svg>
                </a>
              ))}
            </div>
          </ControlSection>
        )}

        {/* Supplemental Guidance (NIST only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-technologies" />

        {/* Related Controls */}
        {control.related_controls && control.related_controls.length > 0 && (
          <ControlSection
            id="related-controls"
            tocLabel="Related Controls"
            title={frameworkId === 'fedramp-20x-ksi'
              ? 'NIST 800-53 Controls'
              : `Related ${frameworkId === 'pci-dss-v4' ? 'Requirements' : 'Controls'}`}
          >
            <div className="flex flex-wrap gap-2">
              {control.related_controls.map((relatedId) => {
                const linkPath = frameworkId === 'fedramp-20x-ksi'
                  ? `/frameworks/nist-800-53-r5/${slugify(relatedId)}`
                  : `${basePath}/${frameworkId}/${slugify(relatedId)}`;

                return (
                  <a
                    key={relatedId}
                    href={linkPath}
                    className="inline-flex items-center rounded-md border border-border/70 bg-card/50 px-2.5 py-1 font-mono text-xs uppercase text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    {relatedId}
                  </a>
                );
              })}
            </div>
          </ControlSection>
        )}

        {/* FRMR requirements, Trust Center, and programmatic queries (FedRAMP 20x KSI only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-related" ksiReferences={ksiReferences} />

        {/* Assessment Interview Topics */}
        {control.assessment_questions && control.assessment_questions.length > 0 && (
          <ControlSection
            id="assessment-topics"
            tocLabel={isFedRampKSIControl(control) ? '20x Assessment' : 'Assessment Topics'}
            title={isFedRampKSIControl(control) ? '20x Assessment Focus Areas' : 'Assessment Interview Topics'}
          >
            <p className="text-sm text-muted-foreground">
              {isFedRampKSIControl(control)
                ? 'Aligned with FedRAMP 20x Phase Two assessment methodology'
                : 'Questions assessors commonly ask'}
            </p>
            <div className="rounded-lg border border-border/60 bg-card/40 p-5 space-y-5">
              {control.assessment_questions.map((group) => (
                <div key={group.category} className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.category}
                  </h3>
                  <ul className="space-y-2">
                    {group.questions.map((q, j) => (
                      <li key={j} className="text-sm text-foreground/90 leading-relaxed flex gap-2.5">
                        <span className="text-primary/70 shrink-0" aria-hidden="true">•</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </ControlSection>
        )}

        {/* Update History (FedRAMP 20x KSI only) */}
        <FrameworkSections control={control} frameworkId={frameworkId} slot="after-assessment" />

        {/* Footer navigation */}
        {neighbors ? (
          <ControlNavFooter
            neighbors={neighbors}
            frameworkId={frameworkId}
            family={control.family}
            familyLabel={familyLabel}
            basePath={basePath}
            controlTerm={frameworkId === 'pci-dss-v4' ? 'requirements' : 'controls'}
            scope={navScope}
            onScopeChange={handleScopeChange}
          />
        ) : (
          <footer className="pt-7 border-t border-border/50">
            <div className="flex items-center justify-between text-sm">
              <a
                href={`${basePath}/${frameworkId}`}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-2"
              >
                <span>←</span>
                <span>Back to all {frameworkId === 'pci-dss-v4' ? 'requirements' : 'controls'}</span>
              </a>
              <span className="text-muted-foreground font-mono text-xs">
                {familyLabel} {control.family}
              </span>
            </div>
          </footer>
        )}
      </article>

      <aside className="docs-toc-rail hidden xl:block sticky top-[calc(var(--header-height)+1.5rem)]">
        <OnThisPageToc
          containerSelector="[data-toc-container]"
          resetKey={control.control_id}
        />
      </aside>
    </div>
  );
}
