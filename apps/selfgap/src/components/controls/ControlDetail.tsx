import * as React from 'react';
import { useState, useEffect } from 'react';
import { ChevronRightIcon } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { BaselineBadges } from './BaselineBadge';
import { ImpactBadges } from './ImpactBadges';
import { CloudImplementation } from './CloudImplementation';
import { FormattedDescription } from './FormattedDescription';
import { FormattedProse } from './FormattedProse';
import { FormattedSTIGContent } from './FormattedSTIGContent';
import { FormattedMarkdown } from './FormattedMarkdown';
import { EnhancementGraph } from './EnhancementGraph';
import { slugify, getFrameworkConfig, getBasePath, getFamilyName, getAllControls, type ControlNeighbors } from '@/data/controls';
import { ControlNavFooter } from './ControlNavFooter';
import { useSwipeNavigation } from '@/hooks/useSwipeNavigation';
import {
  getNavigationScope,
  setNavigationScope,
  getParameterOverrideEnabled,
  setParameterOverrideEnabled,
} from '@/lib/storage/settings-store';
import { substituteParameters, getBestBaselineParams } from '@/lib/fedramp-param-substitution';
import { getCrossFrameworkMappings } from '@/data/crosswalk';
import { getCloudImplementation } from '@/data/cloud-implementations';
import { getTrustCenterComponents, getImplementationInsight } from '@/data/ksi-trust-center-components';
import { getKSIProgrammaticQueries } from '@/data/ksi-programmatic-queries';
import { getTermDefinition } from '@/data/fedramp-20x-glossary';
import { getKSIRequirements } from '@/data/fedramp-20x-requirements';
import { TrustCenterComponents } from './TrustCenterComponents';
import { KSIProgrammaticQueries } from './KSIProgrammaticQueries';
import { KSIRequirements } from './KSIRequirements';
import { TermPopover } from '@/components/ui/term-popover';
import { getTechnologiesForControl, getTechnologyPath } from '@/data/technology-guides';
import { buildControlGraph, getEnhancementControls, parseParentControlId } from '@/lib/control-graph';
import { MonacoCodeBlock } from '@/components/ui/MonacoCodeBlock';
import type { Control, PciGuidance, FedRAMPBaselineData, DoDImpactLevelData, ITSG33ProfileData, NistControl, ConfigExample, KubernetesGuidance } from '@/data/types';
import { AskAISection } from '@/components/ai/AskAISection';
import { CompareButton } from '@/components/controls/CompareButton';
import { isNistControl, isPciControl, isOWASPLLMRisk, isFedRampKSIControl, isFedRAMPControl, isDoDSRGControl, isISO27001Control, isNistCSFControl, isSTIGControl, isAIRMFControl, isEUAIActControl, isITSG33Control, isSSDFControl, isNIST171Control, isCMMCControl, isAdobeCCFControl, isGovRAMPControl, isCISControl, isAIUCControl } from '@/data/types';

interface ControlDetailProps {
  control: Control;
  frameworkId: string;
  neighbors?: ControlNeighbors;
}

// Helper component for guidance sections
function GuidanceSection({ title, content }: { title: string; content?: string }) {
  if (!content) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-primary/80">{title}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
        {content}
      </p>
    </div>
  );
}

// Helper component for collapsible code examples
function CollapsibleCodeExamples({ examples }: { examples: ConfigExample[] }) {
  const [expandedExamples, setExpandedExamples] = useState<Set<number>>(new Set([0])); // First expanded by default

  const toggleExample = (index: number) => {
    setExpandedExamples((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2">
      {examples.map((example, index) => (
        <div key={index} className="rounded-md border border-border overflow-hidden">
          <button
            onClick={() => toggleExample(index)}
            aria-expanded={expandedExamples.has(index)}
            aria-label={`Toggle ${example.title} example`}
            className="w-full flex items-center gap-2 px-3 py-2 bg-muted/50 hover:bg-muted transition-colors text-left"
          >
            <ChevronRightIcon className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${expandedExamples.has(index) ? 'rotate-90' : ''}`} />
            <span className="text-sm text-foreground flex-1 truncate">{example.title}</span>
            <span className="text-xs px-1.5 py-0.5 rounded bg-background text-muted-foreground border border-border">
              {example.language.toUpperCase()}
            </span>
          </button>
          {expandedExamples.has(index) && (
            <div className="relative">
              {example.discussion && (
                <div className="px-3 py-2 bg-primary/5 border-b border-border">
                  <p className="text-xs text-foreground/80 leading-relaxed italic">
                    {example.discussion}
                  </p>
                </div>
              )}
              <MonacoCodeBlock code={example.code} language={example.language} height="auto" />
              {example.source && (
                <div className="px-3 py-2 border-t border-border bg-muted/30">
                  <span className="text-xs text-muted-foreground">Source: {example.source}</span>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// Helper component for Kubernetes guidance with narrative and examples
function KubernetesGuidanceSection({ guidance }: { guidance: KubernetesGuidance }) {
  return (
    <div className="space-y-6">
      {/* Overview */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground/80">What This Control Means in Practice</h3>
        <Card className="bg-blue-500/5 border-blue-500/20">
          <CardContent>
            <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
              {guidance.overview}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Attribute Examples */}
      {guidance.attribute_examples && guidance.attribute_examples.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground/80">Common Attributes</h3>
          <Card className="bg-muted/30 border-border">
            <CardContent>
              <ul className="space-y-2">
                {guidance.attribute_examples.map((attr, i) => (
                  <li key={i} className="text-sm text-muted-foreground leading-relaxed flex gap-2">
                    <span className="text-primary shrink-0">•</span>
                    <span>{attr}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Implementation Examples */}
      {guidance.examples && guidance.examples.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground/80">Implementation Examples</h3>
          <CollapsibleCodeExamples examples={guidance.examples} />
        </div>
      )}

      {/* Validation */}
      {guidance.validation && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground/80">How to Validate</h3>
          <Card className="bg-emerald-500/5 border-emerald-500/20">
            <CardContent>
              <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                {guidance.validation}
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// Legacy helper for raw kubernetes examples (backwards compatibility)
function KubernetesExamplesSection({ examples }: { examples: ConfigExample[] }) {
  return <CollapsibleCodeExamples examples={examples} />;
}

// Parse formatted FedRAMP parameters "(h) (1): value" into grouped structure
interface ParameterItem {
  number?: string;
  value: string;
}

interface ParameterGroup {
  letter: string;
  items: ParameterItem[];
}

function parseFormattedParameters(text: string): ParameterGroup[] {
  const lines = text.split('\n');
  const groups: Map<string, ParameterItem[]> = new Map();

  for (const line of lines) {
    // Match patterns like "(h) (1): value" or "(j): value"
    const match = line.match(/^\(([a-z])\)(?:\s*\((\d+)\))?\s*:\s*(.+)$/);
    if (match) {
      const letter = match[1];
      const number = match[2] || undefined;
      const value = match[3].trim();

      if (!groups.has(letter)) {
        groups.set(letter, []);
      }
      groups.get(letter)!.push({ number, value });
    }
  }

  // Convert to array, sorted by letter
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([letter, items]) => ({ letter, items }));
}

export function ControlDetail({ control, frameworkId, neighbors }: ControlDetailProps) {
  const config = getFrameworkConfig(frameworkId);
  const basePath = getBasePath(frameworkId);

  // Swipe navigation — scope is shared with ControlNavFooter
  const [navScope, setNavScope] = useState<'all' | 'family'>('all');

  useEffect(() => {
    getNavigationScope().then(setNavScope);
  }, []);

  const handleScopeChange = (newScope: 'all' | 'family') => {
    setNavScope(newScope);
    setNavigationScope(newScope);
  };

  // FedRAMP parameter override toggle
  const [paramOverride, setParamOverride] = useState(false);

  useEffect(() => {
    if (isFedRAMPControl(control)) {
      getParameterOverrideEnabled().then(setParamOverride);
    }
  }, [control]);

  const handleParamOverrideChange = (enabled: boolean) => {
    setParamOverride(enabled);
    setParameterOverrideEnabled(enabled);
  };

  const prevUrl = neighbors
    ? (navScope === 'family' ? neighbors.prevFamily?.url : neighbors.prev?.url) ?? null
    : null;
  const nextUrl = neighbors
    ? (navScope === 'family' ? neighbors.nextFamily?.url : neighbors.next?.url) ?? null
    : null;

  const { bind } = useSwipeNavigation({ prevUrl, nextUrl });

  return (
    <article className="space-y-8" {...bind()} style={{ touchAction: 'pan-y' }}>
      {/* Header */}
      <header className="space-y-4">
        <nav className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground flex-wrap">
          <a href="/" className="hover:text-foreground transition-colors">Home</a>
          <span>/</span>
          <a href={`${basePath}/${frameworkId}`} className="hover:text-foreground transition-colors">
            {config.name}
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
            {control.family} — {getFamilyName(frameworkId, control.family)}
          </a>
          <span>/</span>
          {/* Show section for PCI-DSS */}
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

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          <span className="font-mono text-primary">{control.control_id}</span>
          <span className="mx-3 text-muted-foreground">—</span>
          <span>{control.title}</span>
        </h1>

        {/* Section title for PCI-DSS */}
        {isPciControl(control) && control.section_title && (
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{control.section}</span>: {control.section_title}
          </p>
        )}

        {/* Only show baselines for NIST controls */}
        {isNistControl(control) && <BaselineBadges control={control} />}

        {/* Only show impact levels for FedRAMP KSI indicators */}
        {isFedRampKSIControl(control) && <ImpactBadges control={control} />}

        {/* Former ID for FedRAMP 20x KSI */}
        {isFedRampKSIControl(control) && control.fka && (
          <p className="text-sm text-muted-foreground">
            Formerly <span className="font-mono">{control.fka}</span>
          </p>
        )}

        {/* GovRAMP baselines + Core Control badge */}
        {isGovRAMPControl(control) && (
          <div className="flex flex-wrap gap-2">
            {control.baselines.low?.included && (
              <Badge variant="secondary" className="text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">Low</Badge>
            )}
            {control.baselines.moderate?.included && (
              <Badge variant="secondary" className="text-xs bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30">Moderate</Badge>
            )}
            {control.core_control && (
              <Badge variant="secondary" className="text-xs bg-sky-500/20 text-sky-700 dark:text-sky-400 border-sky-500/30">Core Control</Badge>
            )}
          </div>
        )}

        {/* FedRAMP Rev 5 baselines */}
        {isFedRAMPControl(control) && (
          <div className="flex flex-wrap gap-2">
            {control.baselines.li_saas?.included && (
              <Badge variant="outline" className="text-xs">LI-SaaS</Badge>
            )}
            {control.baselines.low?.included && (
              <Badge variant="secondary" className="text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">Low</Badge>
            )}
            {control.baselines.moderate?.included && (
              <Badge variant="secondary" className="text-xs bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30">Moderate</Badge>
            )}
            {control.baselines.high?.included && (
              <Badge variant="secondary" className="text-xs bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/30">High</Badge>
            )}
          </div>
        )}

        {/* DoD SRG impact levels */}
        {isDoDSRGControl(control) && (
          <div className="flex flex-wrap gap-2">
            {control.impact_levels.il4_mod?.included && (
              <Badge variant="secondary" className="text-xs bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/30">IL4 Mod</Badge>
            )}
            {control.impact_levels.il4_high?.included && (
              <Badge variant="secondary" className="text-xs bg-indigo-500/20 text-indigo-700 dark:text-indigo-400 border-indigo-500/30">IL4 High</Badge>
            )}
            {control.impact_levels.il5?.included && (
              <Badge variant="secondary" className="text-xs bg-purple-500/20 text-purple-700 dark:text-purple-400 border-purple-500/30">IL5</Badge>
            )}
            {control.impact_levels.il6?.included && (
              <Badge variant="secondary" className="text-xs bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/30">IL6</Badge>
            )}
          </div>
        )}

        {/* ITSG-33 profile badges (Canadian Government) */}
        {isITSG33Control(control) && (
          <div className="flex flex-wrap gap-2">
            {control.profiles.pbmm?.included && (
              <Badge variant="secondary" className="text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                PBMM{control.profiles.pbmm.priority && ` (P${control.profiles.pbmm.priority})`}
              </Badge>
            )}
            {control.profiles.secret?.included && (
              <Badge variant="secondary" className="text-xs bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30">
                Secret{control.profiles.secret.priority && ` (P${control.profiles.secret.priority})`}
              </Badge>
            )}
            {control.class && (
              <Badge variant="outline" className="text-xs">{control.class}</Badge>
            )}
          </div>
        )}

        {/* SSDF practice badge */}
        {isSSDFControl(control) && (
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="text-xs bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/30">
              {control.practice_id}
            </Badge>
          </div>
        )}

        {/* NIST 800-171 requirement type badge */}
        {isNIST171Control(control) && (
          <div className="flex flex-wrap gap-2">
            <Badge
              variant="secondary"
              className={`text-xs ${
                control.requirement_type === 'basic'
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30'
              }`}
            >
              {control.requirement_type === 'basic' ? 'Basic Requirement' : 'Derived Requirement'}
            </Badge>
          </div>
        )}

        {/* CMMC level badges */}
        {isCMMCControl(control) && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="secondary"
              className={`text-xs ${
                control.cmmc_level === 1
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  : control.cmmc_level === 2
                  ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30'
                  : 'bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/30'
              }`}
            >
              Level {control.cmmc_level}
            </Badge>
            {control.far_clause && (
              <Badge variant="outline" className="text-xs font-mono">
                FAR {control.far_clause}
              </Badge>
            )}
            {control.nist_800_171 && (
              <a
                href={`/frameworks/nist-800-171-r2/${slugify(control.nist_800_171)}`}
                className="inline-block"
              >
                <Badge variant="outline" className="text-xs font-mono hover:bg-secondary/80 transition-colors">
                  800-171: {control.nist_800_171}
                </Badge>
              </a>
            )}
            {control.nist_800_172 && (
              <Badge variant="outline" className="text-xs font-mono">
                800-172: {control.nist_800_172}
              </Badge>
            )}
          </div>
        )}

        {/* STIG severity badge */}
        {isSTIGControl(control) && (
          <div className="flex flex-wrap items-center gap-2">
            {control.severity === 'high' && (
              <Badge className="text-xs bg-red-500/20 text-red-700 dark:text-red-400 border-red-500/30">
                CAT I - High
              </Badge>
            )}
            {control.severity === 'medium' && (
              <Badge className="text-xs bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 border-yellow-500/30">
                CAT II - Medium
              </Badge>
            )}
            {control.severity === 'low' && (
              <Badge className="text-xs bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/30">
                CAT III - Low
              </Badge>
            )}
            {control.version_code && (
              <Badge variant="outline" className="text-xs font-mono">
                {control.version_code}
              </Badge>
            )}
          </div>
        )}

        {/* CIS Controls - Implementation Groups, Asset Type, Security Function */}
        {isCISControl(control) && (
          <div className="flex flex-wrap items-center gap-2">
            {([
              { key: 'ig1' as const, label: 'IG1', className: 'text-xs bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' },
              { key: 'ig2' as const, label: 'IG2', className: 'text-xs bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30' },
              { key: 'ig3' as const, label: 'IG3', className: 'text-xs bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/30' },
            ] as const).filter(b => control[b.key]).map(b => (
              <Badge key={b.key} variant="secondary" className={b.className}>{b.label}</Badge>
            ))}
            {control.asset_type && (
              <Badge variant="outline" className="text-xs">{control.asset_type}</Badge>
            )}
            {control.security_function && (
              <Badge variant="outline" className="text-xs">{control.security_function}</Badge>
            )}
          </div>
        )}
      </header>

      {/* Customized Approach Objective (PCI-DSS only) */}
      {isPciControl(control) && control.customized_approach_objective && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Customized Approach Objective
          </h2>
          <Card className="bg-primary/5 border-primary/20">
            <CardContent>
              <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                {control.customized_approach_objective}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Description */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            {config.id === 'pci-dss-v4' ? 'Requirement Description' : 'Control Description'}
          </h2>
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
      {isFedRampKSIControl(control) && control.terms && control.terms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Defined terms:</span>
          {control.terms.map((term) => {
            const definition = getTermDefinition(term);
            return definition ? (
              <TermPopover key={term} term={definition}>{term}</TermPopover>
            ) : (
              <Badge key={term} variant="outline" className="text-xs font-normal">
                {term}
              </Badge>
            );
          })}
        </div>
      )}

      {/* Applicability Notes (PCI-DSS only) */}
      {isPciControl(control) && control.applicability_notes && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Applicability Notes
          </h2>
          <Card className="bg-muted/30 border-border">
            <CardContent>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                {control.applicability_notes}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Testing Procedures (PCI-DSS only) */}
      {isPciControl(control) && control.testing_procedures && control.testing_procedures.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Testing Procedures
          </h2>
          <div className="space-y-3">
            {control.testing_procedures.map((proc) => (
              <Card key={proc.id} className="bg-muted/50 border-border">
                <CardContent>
                  <div className="flex gap-3">
                    <span className="font-mono text-primary text-sm shrink-0">{proc.id}</span>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {proc.text}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Guidance (PCI-DSS only) - Structured */}
      {isPciControl(control) && control.guidance && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Guidance
          </h2>
          <Card className="bg-muted/50 border-border">
            <CardContent className="space-y-6">
              <GuidanceSection title="Purpose" content={control.guidance.purpose} />
              <GuidanceSection title="Good Practice" content={control.guidance.good_practice} />
              <GuidanceSection title="Definitions" content={control.guidance.definitions} />
              <GuidanceSection title="Examples" content={control.guidance.examples} />
              <GuidanceSection title="Further Information" content={control.guidance.further_information} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* NIST CSF 2.0 Mappings (ISO 27001 only) */}
      {isISO27001Control(control) && control.csf_mappings && control.csf_mappings.filter(csf => csf.includes('-')).length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            NIST CSF 2.0 Mappings
          </h2>
          <Card className="bg-muted/50 border-border">
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {control.csf_mappings
                  .filter((csf) => csf.includes('-'))  // Only subcategories (GV.OV-01), not categories (GV, GV.OV)
                  .map((csf) => (
                    <a
                      key={csf}
                      href={`/frameworks/nist-csf-v2/${slugify(csf)}`}
                      className="px-2 py-1 text-xs font-mono rounded border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                    >
                      {csf}
                    </a>
                  ))}
              </div>
              <p className="text-xs text-muted-foreground/70 italic">
                Control mappings sourced from{' '}
                <a
                  href="https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=154"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  NIST OLIR Catalog
                </a>{' '}
                (public domain).
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* FedRAMP Baseline-Specific Data (Tabbed) */}
      {isFedRAMPControl(control) && (() => {
        // Check if control is included in any baseline
        const baselines = control.baselines;
        const isIncluded = (data?: FedRAMPBaselineData) => data?.included;

        const inLow = isIncluded(baselines.low);
        const inMod = isIncluded(baselines.moderate);
        const inHigh = isIncluded(baselines.high);

        if (!inLow && !inMod && !inHigh) return null;

        // Determine default tab (highest applicable baseline)
        const defaultTab = inHigh ? 'high' : inMod ? 'moderate' : 'low';

        // Render parameter groups for a baseline
        const renderParameterGroups = (params: string | null | undefined) => {
          if (!params) return null;
          const groups = parseFormattedParameters(params);
          if (groups.length === 0) return null;

          return (
            <div className="space-y-3">
              {groups.map((group) => (
                <div
                  key={group.letter}
                  className="relative pl-4 border-l-2 border-emerald-500/30 hover:border-emerald-500/60 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <span className="shrink-0 w-6 h-6 flex items-center justify-center rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-sm font-mono font-semibold border border-emerald-500/20">
                      {group.letter}
                    </span>
                    <div className="flex-1 min-w-0">
                      {group.items.length === 1 && !group.items[0].number ? (
                        <Badge
                          variant="outline"
                          className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-normal"
                        >
                          {group.items[0].value}
                        </Badge>
                      ) : (
                        <div className="space-y-1.5">
                          {group.items.map((item, idx) => (
                            <div key={idx} className="flex items-start gap-2">
                              <span className="shrink-0 w-5 h-5 flex items-center justify-center text-xs font-mono text-muted-foreground">
                                {item.number}.
                              </span>
                              <Badge
                                variant="outline"
                                className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-normal"
                              >
                                {item.value}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          );
        };

        // Render a single baseline tab content
        const renderBaselineContent = (data: FedRAMPBaselineData | undefined) => {
          if (!data) {
            return (
              <p className="text-sm text-muted-foreground italic">
                This control is not included in this baseline.
              </p>
            );
          }

          const hasParams = data.fedramp_parameters;
          const hasAddlReqs = data.additional_requirements;

          if (!hasParams && !hasAddlReqs) {
            return (
              <p className="text-sm text-muted-foreground italic">
                No FedRAMP-specific parameter values or requirements for this baseline.
              </p>
            );
          }

          return (
            <div className="space-y-6">
              {hasParams && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground/80">
                    Parameter Values
                  </h3>
                  {renderParameterGroups(data.fedramp_parameters)}
                </div>
              )}
              {hasAddlReqs && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground/80">
                    Additional Requirements and Guidance
                  </h3>
                  <Card className="bg-amber-500/5 border-amber-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {data.additional_requirements}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              )}
            </div>
          );
        };

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              FedRAMP Baseline Requirements
            </h2>
            <Tabs defaultValue={defaultTab} className="w-full">
              <TabsList className="grid w-full grid-cols-3 mb-4">
                <TabsTrigger
                  value="low"
                  disabled={!baselines.low?.included}
                  className="data-[state=active]:bg-emerald-500/20 data-[state=active]:text-emerald-700 dark:data-[state=active]:text-emerald-400"
                >
                  Low
                </TabsTrigger>
                <TabsTrigger
                  value="moderate"
                  disabled={!baselines.moderate?.included}
                  className="data-[state=active]:bg-amber-500/20 data-[state=active]:text-amber-700 dark:data-[state=active]:text-amber-400"
                >
                  Moderate
                </TabsTrigger>
                <TabsTrigger
                  value="high"
                  disabled={!baselines.high?.included}
                  className="data-[state=active]:bg-rose-500/20 data-[state=active]:text-rose-700 dark:data-[state=active]:text-rose-400"
                >
                  High
                </TabsTrigger>
              </TabsList>
              <TabsContent value="low" className="mt-0">
                {renderBaselineContent(baselines.low)}
              </TabsContent>
              <TabsContent value="moderate" className="mt-0">
                {renderBaselineContent(baselines.moderate)}
              </TabsContent>
              <TabsContent value="high" className="mt-0">
                {renderBaselineContent(baselines.high)}
              </TabsContent>
            </Tabs>
          </section>
        );
      })()}

      {/* GovRAMP Discussion */}
      {isGovRAMPControl(control) && control.discussion && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Discussion
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.discussion} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* FedRAMP Discussion */}
      {isFedRAMPControl(control) && control.discussion && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Discussion
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.discussion} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* ITSG-33 Supplemental Guidance */}
      {isITSG33Control(control) && control.discussion && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Supplemental Guidance
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.discussion} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* ITSG-33 Tailoring Guidance */}
      {isITSG33Control(control) && control.tailoring_guidance && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Tailoring Guidance
          </h2>
          <Card className="bg-emerald-500/5 border-emerald-500/20 py-3">
            <CardContent>
              <FormattedProse text={control.tailoring_guidance} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* NIST 800-171 Discussion */}
      {isNIST171Control(control) && control.discussion && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Discussion
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.discussion} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* ITSG-33 Profile Parameters (Tabbed) */}
      {isITSG33Control(control) && (() => {
        const profiles = control.profiles;
        const inPBMM = profiles.pbmm?.included;
        const inSecret = profiles.secret?.included;

        // Check if either profile has parameters to display
        const hasParams = profiles.pbmm?.parameters || profiles.secret?.parameters;
        if (!hasParams) return null;

        const defaultTab = inPBMM ? 'pbmm' : 'secret';

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              Profile-Specific Parameters
            </h2>
            <Tabs defaultValue={defaultTab} className="w-full">
              <TabsList className="grid w-full grid-cols-2 mb-4">
                <TabsTrigger
                  value="pbmm"
                  disabled={!inPBMM}
                  className="data-[state=active]:bg-emerald-500/20 data-[state=active]:text-emerald-700 dark:data-[state=active]:text-emerald-400"
                >
                  PBMM
                </TabsTrigger>
                <TabsTrigger
                  value="secret"
                  disabled={!inSecret}
                  className="data-[state=active]:bg-amber-500/20 data-[state=active]:text-amber-700 dark:data-[state=active]:text-amber-400"
                >
                  Secret
                </TabsTrigger>
              </TabsList>
              <TabsContent value="pbmm" className="mt-0">
                {profiles.pbmm?.parameters ? (
                  <Card className="bg-emerald-500/5 border-emerald-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {profiles.pbmm.parameters}
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <p className="text-sm text-muted-foreground italic">
                    No specific parameters for PBMM profile.
                  </p>
                )}
              </TabsContent>
              <TabsContent value="secret" className="mt-0">
                {profiles.secret?.parameters ? (
                  <Card className="bg-amber-500/5 border-amber-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {profiles.secret.parameters}
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <p className="text-sm text-muted-foreground italic">
                    No specific parameters for Secret profile.
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </section>
        );
      })()}

      {/* DoD SRG Impact Level-Specific Data (Tabbed) */}
      {isDoDSRGControl(control) && (() => {
        const levels = control.impact_levels;
        const isIncluded = (data?: DoDImpactLevelData) => data?.included;

        const inIL4Mod = isIncluded(levels.il4_mod);
        const inIL4High = isIncluded(levels.il4_high);
        const inIL5 = isIncluded(levels.il5);
        const inIL6 = isIncluded(levels.il6);

        if (!inIL4Mod && !inIL4High && !inIL5 && !inIL6) return null;

        // Determine default tab (highest applicable level)
        const defaultTab = inIL6 ? 'il6' : inIL5 ? 'il5' : inIL4High ? 'il4_high' : 'il4_mod';

        // Render a single impact level tab content
        const renderImpactLevelContent = (data: DoDImpactLevelData | undefined) => {
          if (!data) {
            return (
              <p className="text-sm text-muted-foreground italic">
                This control is not included at this impact level.
              </p>
            );
          }

          const hasFedrampParams = data.fedramp_parameters;
          const hasDodParams = data.dod_parameters;
          const hasAddlReqs = data.additional_requirements;

          if (!hasFedrampParams && !hasDodParams && !hasAddlReqs) {
            return (
              <p className="text-sm text-muted-foreground italic">
                No specific parameter values or requirements for this impact level.
              </p>
            );
          }

          return (
            <div className="space-y-6">
              {hasFedrampParams && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground/80">
                    FedRAMP Parameter Values
                  </h3>
                  <Card className="bg-emerald-500/5 border-emerald-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {data.fedramp_parameters}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              )}
              {hasDodParams && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground/80">
                    DoD FedRAMP+ Parameters
                  </h3>
                  <Card className="bg-blue-500/5 border-blue-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {data.dod_parameters}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              )}
              {hasAddlReqs && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground/80">
                    Additional Requirements and Guidance
                  </h3>
                  <Card className="bg-amber-500/5 border-amber-500/20">
                    <CardContent>
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                        {data.additional_requirements}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              )}
            </div>
          );
        };

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              DoD Impact Level Requirements
            </h2>
            <Tabs defaultValue={defaultTab} className="w-full">
              <TabsList className="grid w-full grid-cols-4 mb-4">
                <TabsTrigger
                  value="il4_mod"
                  disabled={!levels.il4_mod?.included}
                  className="data-[state=active]:bg-blue-500/20 data-[state=active]:text-blue-700 dark:data-[state=active]:text-blue-400"
                >
                  IL4 Mod
                </TabsTrigger>
                <TabsTrigger
                  value="il4_high"
                  disabled={!levels.il4_high?.included}
                  className="data-[state=active]:bg-indigo-500/20 data-[state=active]:text-indigo-700 dark:data-[state=active]:text-indigo-400"
                >
                  IL4 High
                </TabsTrigger>
                <TabsTrigger
                  value="il5"
                  disabled={!levels.il5?.included}
                  className="data-[state=active]:bg-purple-500/20 data-[state=active]:text-purple-700 dark:data-[state=active]:text-purple-400"
                >
                  IL5
                </TabsTrigger>
                <TabsTrigger
                  value="il6"
                  disabled={!levels.il6?.included}
                  className="data-[state=active]:bg-rose-500/20 data-[state=active]:text-rose-700 dark:data-[state=active]:text-rose-400"
                >
                  IL6
                </TabsTrigger>
              </TabsList>
              <TabsContent value="il4_mod" className="mt-0">
                {renderImpactLevelContent(levels.il4_mod)}
              </TabsContent>
              <TabsContent value="il4_high" className="mt-0">
                {renderImpactLevelContent(levels.il4_high)}
              </TabsContent>
              <TabsContent value="il5" className="mt-0">
                {renderImpactLevelContent(levels.il5)}
              </TabsContent>
              <TabsContent value="il6" className="mt-0">
                {renderImpactLevelContent(levels.il6)}
              </TabsContent>
            </Tabs>
          </section>
        );
      })()}

      {/* DoD SRG Discussion */}
      {isDoDSRGControl(control) && control.discussion && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Discussion
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.discussion} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* STIG Check Content */}
      {isSTIGControl(control) && control.check_content && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Check Content
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedSTIGContent content={control.check_content} type="check" />
            </CardContent>
          </Card>
        </section>
      )}

      {/* STIG Fix Text */}
      {isSTIGControl(control) && control.fix_text && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Remediation
          </h2>
          <Card className="bg-primary/5 border-primary/20 py-3">
            <CardContent>
              <FormattedSTIGContent content={control.fix_text} type="remediation" />
            </CardContent>
          </Card>
        </section>
      )}

      {/* STIG CCI References */}
      {isSTIGControl(control) && control.cci_refs && control.cci_refs.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            CCI References
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.cci_refs.map((cci) => (
              <a
                key={cci}
                href="https://ncp.nist.gov/checklist/996"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block"
              >
                <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                  {cci}
                </Badge>
              </a>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Control Correlation Identifiers (CCIs) map STIG findings to NIST 800-53 controls.
          </p>
        </section>
      )}

      {/* AI RMF About */}
      {isAIRMFControl(control) && control.about && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            About
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedMarkdown text={control.about} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* AI RMF Suggested Actions */}
      {isAIRMFControl(control) && control.suggested_actions && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Suggested Actions
          </h2>
          <Card className="bg-primary/5 border-primary/20 py-3">
            <CardContent>
              <FormattedMarkdown text={control.suggested_actions} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* AI RMF Documentation Guidance */}
      {isAIRMFControl(control) && control.documentation && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Documentation Guidance
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedMarkdown text={control.documentation} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* AI RMF References */}
      {isAIRMFControl(control) && control.references && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            References
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedMarkdown text={control.references} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* AI RMF AI Actors and Topics */}
      {isAIRMFControl(control) && ((control.ai_actors && control.ai_actors.length > 0) || (control.topics && control.topics.length > 0)) && (
        <section className="space-y-4">
          {control.ai_actors && control.ai_actors.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                AI Actors
              </h2>
              <div className="flex flex-wrap gap-2">
                {control.ai_actors.map((actor, i) => (
                  <Badge key={i} variant="secondary" className="font-normal">
                    {actor}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {control.topics && control.topics.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                Topics
              </h2>
              <div className="flex flex-wrap gap-2">
                {control.topics.map((topic, i) => (
                  <Badge key={i} variant="outline" className="font-normal">
                    {topic}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* EU AI Act Risk Tier and Details */}
      {isEUAIActControl(control) && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-4 items-center">
            {/* Risk Tier Badge */}
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-muted-foreground">Risk Tier</h2>
              <Badge
                variant={
                  control.risk_tier === 'prohibited' ? 'destructive' :
                  control.risk_tier === 'high-risk' ? 'default' :
                  control.risk_tier === 'limited-risk' ? 'secondary' :
                  control.risk_tier === 'gpai' ? 'outline' :
                  'secondary'
                }
                className={`text-sm ${
                  control.risk_tier === 'prohibited' ? 'bg-red-600 hover:bg-red-700' :
                  control.risk_tier === 'high-risk' ? 'bg-amber-600 hover:bg-amber-700' :
                  control.risk_tier === 'gpai' ? 'bg-purple-600 hover:bg-purple-700 text-white' :
                  ''
                }`}
              >
                {control.risk_tier === 'prohibited' ? 'Prohibited' :
                 control.risk_tier === 'high-risk' ? 'High-Risk' :
                 control.risk_tier === 'limited-risk' ? 'Limited-Risk' :
                 control.risk_tier === 'gpai' ? 'GPAI' :
                 'Minimal-Risk'}
              </Badge>
            </div>

            {/* Article Reference */}
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-muted-foreground">Article</h2>
              <span className="text-sm font-mono">Art. {control.article}</span>
            </div>

            {/* Compliance Deadline */}
            {control.deadline && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Deadline</h2>
                <span className="text-sm">{control.deadline}</span>
              </div>
            )}

            {/* Penalty Tier */}
            {control.penalty_tier && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Penalty</h2>
                <span className="text-sm text-destructive">{control.penalty_tier}</span>
              </div>
            )}
          </div>

          {/* Applies To */}
          {control.applies_to && control.applies_to.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                Applies To
              </h2>
              <div className="flex flex-wrap gap-2">
                {control.applies_to.map((role, i) => (
                  <Badge key={i} variant="outline" className="font-normal capitalize">
                    {role}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Key Requirements */}
          {control.key_requirements && control.key_requirements.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                Key Requirements
              </h2>
              <Card className="bg-muted/50 border-border">
                <CardContent>
                  <ul className="space-y-2">
                    {control.key_requirements.map((req, i) => (
                      <li key={i} className="text-sm text-muted-foreground leading-relaxed flex gap-2">
                        <span className="text-primary shrink-0">•</span>
                        <span>{req}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Use Cases (for high-risk) */}
          {control.use_cases && control.use_cases.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                Applicable Use Cases
              </h2>
              <div className="flex flex-wrap gap-2">
                {control.use_cases.map((useCase, i) => (
                  <Badge key={i} variant="secondary" className="font-normal">
                    {useCase}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* AIUC-1 Application, Frequency, Capabilities & Evidence */}
      {isAIUCControl(control) && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-4 items-center">
            {/* Application Badge */}
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-muted-foreground">Application</h2>
              <Badge
                variant={control.application === 'Mandatory' ? 'default' : 'secondary'}
                className={`text-sm ${control.application === 'Mandatory' ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700 text-white'}`}
              >
                {control.application}
              </Badge>
            </div>

            {/* Frequency */}
            {control.frequency && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Frequency</h2>
                <span className="text-sm">{control.frequency}</span>
              </div>
            )}

            {/* Capabilities */}
            {control.capabilities && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Capabilities</h2>
                <Badge variant="outline" className="text-sm font-normal">
                  {control.capabilities}
                </Badge>
              </div>
            )}
          </div>

          {/* Controls & Evidence */}
          {control.controls_evidence && control.controls_evidence.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-primary">{'>'}</span>
                Controls & Evidence ({control.controls_evidence.length})
              </h2>
              {/* Group by category */}
              {(() => {
                const categories = new Map<string, typeof control.controls_evidence>();
                for (const ev of control.controls_evidence) {
                  const cat = ev.category || 'Other';
                  if (!categories.has(cat)) categories.set(cat, []);
                  categories.get(cat)!.push(ev);
                }
                return Array.from(categories.entries()).map(([category, items]) => (
                  <div key={category} className="space-y-2">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      {category}
                    </h3>
                    {items.map((ev) => (
                      <Card key={ev.evidence_id} className="bg-muted/50 border-border">
                        <CardContent className="space-y-2 py-3">
                          <div className="flex items-start gap-2">
                            <Badge variant="outline" className="text-[11px] px-1.5 py-0 shrink-0 font-mono">
                              {ev.evidence_id}
                            </Badge>
                            <span className="text-sm font-medium">{ev.evidence_title.replace(/^[A-F]\d{3}\.\d+\s*/, '')}</span>
                          </div>
                          {ev.control_application && (
                            <p className="text-xs text-primary/80 font-medium">{ev.control_application}</p>
                          )}
                          {ev.control_text && (
                            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{ev.control_text}</p>
                          )}
                          {ev.typical_evidence && (
                            <div className="text-xs text-muted-foreground/80 border-t border-border pt-2 mt-2">
                              <span className="font-semibold">Typical evidence:</span> {ev.typical_evidence}
                            </div>
                          )}
                          {ev.location && (
                            <div className="text-xs text-muted-foreground/80">
                              <span className="font-semibold">Location:</span> {ev.location}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ));
              })()}
            </div>
          )}
        </section>
      )}

      {/* SSDF Practice Info */}
      {isSSDFControl(control) && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Practice: {control.practice_id}
          </h2>
          <Card className="bg-blue-500/5 border-blue-500/20">
            <CardContent className="space-y-3">
              <h3 className="font-semibold text-foreground">{control.practice_name}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {control.practice_description}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* SSDF Implementation Examples */}
      {isSSDFControl(control) && control.implementation_examples && control.implementation_examples.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Notional Implementation Examples
          </h2>
          <Card className="bg-primary/5 border-primary/20">
            <CardContent>
              <ol className="space-y-3">
                {control.implementation_examples.map((example, i) => (
                  <li key={i} className="text-sm text-foreground/90 leading-relaxed flex gap-3">
                    <span className="font-mono text-primary shrink-0 font-semibold">{i + 1}.</span>
                    <span>{example}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </section>
      )}

      {/* NIST/DoD/FedRAMP Kubernetes Implementation Guidance (preferred) */}
      {(isNistControl(control) || isDoDSRGControl(control) || isFedRAMPControl(control)) &&
       'kubernetes_guidance' in control &&
       control.kubernetes_guidance && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Kubernetes Implementation Guidance
          </h2>
          <KubernetesGuidanceSection guidance={control.kubernetes_guidance} />
        </section>
      )}

      {/* NIST/DoD/FedRAMP Kubernetes Implementation Examples (legacy fallback) */}
      {(isNistControl(control) || isDoDSRGControl(control) || isFedRAMPControl(control)) &&
       !('kubernetes_guidance' in control && control.kubernetes_guidance) &&
       'kubernetes_examples' in control &&
       control.kubernetes_examples &&
       control.kubernetes_examples.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Kubernetes Implementation Examples
          </h2>
          <KubernetesExamplesSection examples={control.kubernetes_examples} />
        </section>
      )}

      {/* SSDF Cross-Framework References */}
      {isSSDFControl(control) && control.references && Object.keys(control.references).length > 0 && (() => {
        // SSDF reference key mappings to display names and our framework IDs
        const SSDF_REF_MAPPINGS: Record<string, { displayName: string; frameworkId?: string }> = {
          'SP80053': { displayName: 'SP 800-53', frameworkId: 'nist-800-53-r5' },
          'NISTCSF': { displayName: 'NIST CSF', frameworkId: 'nist-csf-v2' },
          'BSAFSS': { displayName: 'BSA FSS' },
          'BSIMM': { displayName: 'BSIMM' },
          'CNCFSSCP': { displayName: 'CNCF SSCP' },
          'EO14028': { displayName: 'EO 14028' },
          'IDASOAR': { displayName: 'IDA SOAR' },
          'IEC62443': { displayName: 'IEC 62443' },
          'IR8397': { displayName: 'NIST IR 8397' },
          'ISO27034': { displayName: 'ISO 27034' },
          'ISO29147': { displayName: 'ISO 29147' },
          'ISO30111': { displayName: 'ISO 30111' },
          'MSSDL': { displayName: 'Microsoft SDL' },
          'NISTLABEL': { displayName: 'NIST Labels' },
          'NTIASBOM': { displayName: 'NTIA SBOM' },
          'OWASPASVS': { displayName: 'OWASP ASVS' },
          'OWASPMASVS': { displayName: 'OWASP MASVS' },
          'OWASPSAMM': { displayName: 'OWASP SAMM' },
          'OWASPSCVS': { displayName: 'OWASP SCVS' },
          'PCISSLC': { displayName: 'PCI SSLC' },
          'SCAGILE': { displayName: 'SAFECode Agile' },
          'SCFPSSD': { displayName: 'SAFECode FPSSD' },
          'SCSIC': { displayName: 'SAFECode SIC' },
          'SCTPC': { displayName: 'SAFECode TPC' },
          'SCTTM': { displayName: 'SAFECode TTM' },
          'SP800160': { displayName: 'SP 800-160' },
          'SP800161': { displayName: 'SP 800-161' },
          'SP800181': { displayName: 'SP 800-181 (NICE)' },
          'SP800216': { displayName: 'SP 800-216' },
        };

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              Cross-Framework References
            </h2>
            <p className="text-xs text-muted-foreground">
              Mappings to related frameworks and standards from{' '}
              <a
                href="https://csrc.nist.gov/pubs/sp/800/218/final"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary/70 hover:text-primary hover:underline"
              >
                NIST SP 800-218
              </a>
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(control.references).map(([framework, refs]) => {
                const mapping = SSDF_REF_MAPPINGS[framework];
                const displayName = mapping?.displayName || framework;
                const linkedFrameworkId = mapping?.frameworkId;

                return (
                  <div key={framework} className="rounded-lg border border-border bg-card p-3 space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">{displayName}</h3>
                    <div className="flex flex-wrap gap-1">
                      {refs.slice(0, 8).map((ref) => (
                        linkedFrameworkId ? (
                          <a
                            key={ref}
                            href={`/frameworks/${linkedFrameworkId}/${slugify(ref)}`}
                            className="inline-block"
                          >
                            <Badge
                              variant="outline"
                              className="text-xs font-mono hover:bg-secondary/80 transition-colors"
                            >
                              {ref}
                            </Badge>
                          </a>
                        ) : (
                          <Badge
                            key={ref}
                            variant="outline"
                            className="text-xs font-mono"
                          >
                            {ref}
                          </Badge>
                        )
                      ))}
                      {refs.length > 8 && (
                        <Badge variant="outline" className="text-xs text-muted-foreground">
                          +{refs.length - 8} more
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Vulnerability Types (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.vulnerability_types && control.vulnerability_types.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Vulnerability Types
          </h2>
          <Card className="bg-muted/50 border-border">
            <CardContent>
              <ul className="space-y-3">
                {control.vulnerability_types.map((type, i) => (
                  <li key={i} className="text-sm text-muted-foreground leading-relaxed flex gap-2">
                    <span className="text-primary font-mono shrink-0">{i + 1}.</span>
                    <span>{type}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Common Impacts (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.common_impacts && control.common_impacts.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Common Impacts
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.common_impacts.map((impact, i) => (
              <Badge key={i} variant="destructive" className="font-normal">
                {impact}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {/* Prevention Strategies (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.prevention_strategies && control.prevention_strategies.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Prevention & Mitigation Strategies
          </h2>
          <Card className="bg-primary/5 border-primary/20">
            <CardContent>
              <ol className="space-y-3">
                {control.prevention_strategies.map((strategy, i) => (
                  <li key={i} className="text-sm text-foreground/90 leading-relaxed flex gap-3">
                    <span className="font-mono text-primary shrink-0 font-semibold">{i + 1}.</span>
                    <span>{strategy}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Attack Scenarios (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.attack_scenarios && control.attack_scenarios.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Attack Scenarios
          </h2>
          <div className="space-y-3">
            {control.attack_scenarios.map((scenario, i) => (
              <Card key={i} className="bg-destructive/5 border-destructive/20">
                <CardContent>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-destructive text-sm">#{i + 1}</span>
                      <span className="font-semibold text-sm">{scenario.title}</span>
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed pl-6">
                      {scenario.description}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* MITRE ATLAS Mapping (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.mitre_atlas && control.mitre_atlas.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            MITRE ATLAS Mapping
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.mitre_atlas.map((technique, i) => (
              <a
                key={i}
                href={`https://atlas.mitre.org/techniques/${technique}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block"
              >
                <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                  {technique}
                </Badge>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Related CWEs (OWASP only) */}
      {isOWASPLLMRisk(control) && control.related_cwes && control.related_cwes.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Related CWEs
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.related_cwes.map((cwe) => (
              <a
                key={cwe}
                href={`https://cwe.mitre.org/data/definitions/${cwe.replace('CWE-', '')}.html`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block"
              >
                <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                  {cwe}
                </Badge>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* References (OWASP LLM only) */}
      {isOWASPLLMRisk(control) && control.references && control.references.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            References
          </h2>
          <Card className="bg-muted/50 border-border">
            <CardContent>
              <ul className="space-y-2">
                {control.references.map((ref, i) => (
                  <li key={i}>
                    <a
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-primary hover:underline flex items-center gap-2 break-words"
                    >
                      <span className="text-muted-foreground">•</span>
                      {ref.title}
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Control Enhancements (NIST only) */}
      {isNistControl(control) && control.enhancements && control.enhancements.length > 0 && (() => {
        const allControls = getAllControls(frameworkId);
        const enhancements = getEnhancementControls(control, allControls);
        const graphData = buildControlGraph(control, enhancements, frameworkId);

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              Control Enhancements
              <span className="text-sm text-muted-foreground font-normal">
                ({control.enhancements.length})
              </span>
            </h2>

            {/* Graph visualization */}
            {enhancements.length > 0 && (
              <EnhancementGraph data={graphData} currentControlId={control.control_id} />
            )}

            {/* Badge list */}
            <div className="flex flex-wrap gap-2">
              {control.enhancements.map((enhancementId) => (
                <a
                  key={enhancementId}
                  href={`${basePath}/${frameworkId}/${slugify(enhancementId)}`}
                  className="inline-block"
                >
                  <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                    {enhancementId}
                  </Badge>
                </a>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Cross-Framework Mappings */}
      {(() => {
        const mappings = getCrossFrameworkMappings(control.control_id, frameworkId);
        if (mappings.length === 0) return null;

        // Get source attribution for each crosswalk
        const getCrosswalkSource = (mappedFrameworkId: string, currentFrameworkId: string) => {
          // CSF mappings to other frameworks
          if (currentFrameworkId === 'nist-csf-v2') {
            if (mappedFrameworkId === 'nist-800-53-r5') {
              return {
                name: 'NIST CSF 2.0 Concept Crosswalk',
                url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=186',
              };
            }
            if (mappedFrameworkId === 'pci-dss-v4') {
              return {
                name: 'NIST OLIR Catalog',
                url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=183',
              };
            }
            if (mappedFrameworkId === 'iso-27001-2022') {
              return {
                name: 'NIST OLIR Catalog',
                url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=154',
              };
            }
          }
          // SOC 2 TSC mappings
          if (currentFrameworkId === 'soc2-tsc') {
            return {
              name: 'AICPA TSC mapping structure',
              url: 'https://www.nist.gov/itl/applied-cybersecurity/privacy-engineering/american-institute-certified-public-accountants-aicpa',
            };
          }
          // ISO 27001 to SOC 2
          if (currentFrameworkId === 'iso-27001-2022' && mappedFrameworkId === 'soc2-tsc') {
            return {
              name: 'AICPA TSC mapping structure',
              url: 'https://www.nist.gov/itl/applied-cybersecurity/privacy-engineering/american-institute-certified-public-accountants-aicpa',
            };
          }
          // Other frameworks mapping back to CSF
          if (mappedFrameworkId === 'nist-csf-v2') {
            if (currentFrameworkId === 'nist-800-53-r5') {
              return {
                name: 'NIST CSF 2.0 Concept Crosswalk',
                url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=186',
              };
            }
            if (currentFrameworkId === 'pci-dss-v4') {
              return {
                name: 'NIST OLIR Catalog',
                url: 'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=183',
              };
            }
          }
          // STIG mappings to NIST 800-53 via CCI
          if (mappedFrameworkId === 'nist-800-53-r5' && config.hasSeverityLevels) {
            return {
              name: 'DISA CCI List',
              url: 'https://public.cyber.mil/stigs/cci/',
            };
          }
          // AI RMF crosswalks
          if (currentFrameworkId === 'nist-ai-rmf') {
            if (mappedFrameworkId === 'iso-42001') {
              return {
                name: 'Microsoft/NIST AI RMF to ISO 42001 Crosswalk',
                url: 'https://airc.nist.gov/docs/NIST_AI_RMF_to_ISO_IEC_42001_Crosswalk.pdf',
              };
            }
            if (mappedFrameworkId === 'iso-23894') {
              return {
                name: 'INCITS/AI AI RMF to ISO 23894 Crosswalk',
                url: 'https://airc.nist.gov/docs/AI_RMF_to_ISO_IEC_23894_Crosswalk.pdf',
              };
            }
          }
          // Reverse crosswalks (ISO → AI RMF)
          if (mappedFrameworkId === 'nist-ai-rmf') {
            if (currentFrameworkId === 'iso-42001') {
              return {
                name: 'Microsoft/NIST AI RMF to ISO 42001 Crosswalk',
                url: 'https://airc.nist.gov/docs/NIST_AI_RMF_to_ISO_IEC_42001_Crosswalk.pdf',
              };
            }
            if (currentFrameworkId === 'iso-23894') {
              return {
                name: 'INCITS/AI AI RMF to ISO 23894 Crosswalk',
                url: 'https://airc.nist.gov/docs/AI_RMF_to_ISO_IEC_23894_Crosswalk.pdf',
              };
            }
          }
          return null;
        };

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              Cross-Framework Mappings
            </h2>
            <div className="space-y-4">
              {mappings.map(({ frameworkId: mappedFrameworkId, frameworkName, controlIds }) => {
                const source = getCrosswalkSource(mappedFrameworkId, frameworkId);
                return (
                  <div key={mappedFrameworkId} className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-muted-foreground">
                        {frameworkName}
                      </h3>
                      {source && (
                        <span className="text-xs text-muted-foreground/60">
                          via{' '}
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary/70 hover:text-primary hover:underline"
                          >
                            {source.name}
                          </a>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 items-center">
                      {controlIds.map((controlId) => {
                        // Handle category/family-level mappings that don't have individual control pages
                        let href = `/frameworks/${mappedFrameworkId}/${slugify(controlId)}`;
                        // AI RMF category-level (e.g., "GOVERN 1" or "GOVERN-1.0" → family page)
                        const isCategoryLevel = mappedFrameworkId === 'nist-ai-rmf' && /^(GOVERN|MAP|MEASURE|MANAGE)[\s-]\d+(\.\d+)?$/.test(controlId);
                        if (isCategoryLevel) {
                          const family = controlId.split(/[\s-]/)[0].toLowerCase();
                          href = `/frameworks/nist-ai-rmf/family/${family}`;
                        }
                        // NIST 800-53 family-level refs (e.g., "PT", "CP", "IR" → family page)
                        const isNistFamilyLevel = mappedFrameworkId === 'nist-800-53-r5' && /^[A-Z]{2}$/.test(controlId);
                        if (isNistFamilyLevel) {
                          href = `/frameworks/nist-800-53-r5/family/${controlId.toLowerCase()}`;
                        }
                        // CSF function-level refs (e.g., "GV", "DE") or category-level (e.g., "RS.MA", "RC.RP") → family page
                        const isCsfFunctionLevel = mappedFrameworkId === 'nist-csf-v2' && /^[A-Z]{2}$/.test(controlId);
                        const isCsfCategoryLevel = mappedFrameworkId === 'nist-csf-v2' && /^[A-Z]{2}\.[A-Z]{2}$/.test(controlId);
                        if (isCsfFunctionLevel) {
                          href = `/frameworks/nist-csf-v2/family/${controlId.toLowerCase()}`;
                        } else if (isCsfCategoryLevel) {
                          const family = controlId.split('.')[0].toLowerCase();
                          href = `/frameworks/nist-csf-v2/family/${family}`;
                        }
                        const isFamilyOrCategoryLevel = isCategoryLevel || isNistFamilyLevel || isCsfFunctionLevel || isCsfCategoryLevel;
                        return (
                          <span key={controlId} className="inline-flex items-center gap-1">
                            <a
                              href={href}
                              className="inline-block"
                            >
                              <Badge
                                variant="secondary"
                                className="font-mono hover:bg-secondary/80 transition-colors"
                              >
                                {controlId}
                              </Badge>
                            </a>
                            {!isFamilyOrCategoryLevel && (
                              <CompareButton
                                frameworkId={frameworkId}
                                controlSlug={slugify(control.control_id)}
                                compareWith={{ frameworkId: mappedFrameworkId, controlSlug: slugify(controlId) }}
                                size="sm"
                              />
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Informative References (NIST CSF 2.0 only) */}
      {isNistCSFControl(control) && control.informative_references && control.informative_references.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Informative References
          </h2>
          <p className="text-xs text-muted-foreground">
            Official NIST mappings to external frameworks and standards.{' '}
            <a
              href="https://www.nist.gov/cyberframework"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary/70 hover:text-primary hover:underline"
            >
              Source: NIST CSF 2.0
            </a>
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {control.informative_references.map((ref) => (
              <div key={ref.framework} className="rounded-lg border border-border bg-card p-3 space-y-2">
                <h3 className="text-sm font-semibold text-foreground">{ref.framework}</h3>
                <div className="flex flex-wrap gap-1">
                  {ref.controls.slice(0, 8).map((ctrl) => (
                    <Badge
                      key={ctrl}
                      variant="outline"
                      className="text-xs font-mono"
                    >
                      {ctrl}
                    </Badge>
                  ))}
                  {ref.controls.length > 8 && (
                    <Badge variant="outline" className="text-xs text-muted-foreground">
                      +{ref.controls.length - 8} more
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Cloud Implementation / Programmatic Queries (NIST, FedRAMP Rev 5, DoD SRG) */}
      {(isNistControl(control) || isFedRAMPControl(control) || isDoDSRGControl(control)) && (() => {
        const cloudImpl = getCloudImplementation(control.control_id);
        return cloudImpl ? (
          <section className="space-y-4">
            <CloudImplementation implementation={cloudImpl} />
          </section>
        ) : null;
      })()}

      {/* Adobe CCF Control Metadata */}
      {isAdobeCCFControl(control) && (control.control_theme || control.control_type || control.policy_standard) && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-4 items-center">
            {/* Control Theme */}
            {control.control_theme && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Theme</h2>
                <Badge variant="outline" className="text-xs">
                  {control.control_theme}
                </Badge>
              </div>
            )}

            {/* Control Type */}
            {control.control_type && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Type</h2>
                <Badge
                  variant={
                    control.control_type === 'Preventive' ? 'default' :
                    control.control_type === 'Detective' ? 'secondary' :
                    'outline'
                  }
                  className={`text-xs ${
                    control.control_type === 'Preventive' ? 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30' :
                    control.control_type === 'Detective' ? 'bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/30' :
                    control.control_type === 'Corrective' ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30' :
                    ''
                  }`}
                >
                  {control.control_type}
                </Badge>
              </div>
            )}

            {/* Policy/Standard */}
            {control.policy_standard && (
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-muted-foreground">Policy/Standard</h2>
                <span className="text-sm">{control.policy_standard}</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Adobe CCF Implementation Guidance */}
      {isAdobeCCFControl(control) && control.implementation_guidance && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Implementation Guidance
          </h2>
          <Card className="bg-green-500/5 border-green-500/20">
            <CardContent>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                {control.implementation_guidance}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Adobe CCF Testing Procedure */}
      {isAdobeCCFControl(control) && control.testing_procedure && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Testing Procedure
          </h2>
          <Card className="bg-blue-500/5 border-blue-500/20">
            <CardContent>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                {control.testing_procedure}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Adobe CCF Audit Artifacts */}
      {isAdobeCCFControl(control) && control.audit_artifacts && control.audit_artifacts.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Audit Artifacts
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.audit_artifacts.map((artifact, i) => (
              <Badge key={i} variant="outline" className="font-mono text-xs">
                {artifact}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {/* Adobe CCF Framework Mappings - Attribution: Adobe CCF Open Source (Creative Commons) */}
      {isAdobeCCFControl(control) && control.mappings && Object.keys(control.mappings).length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Framework Mappings
          </h2>
          <p className="text-xs text-muted-foreground">
            Cross-framework mappings provided by{' '}
            <a
              href="https://www.adobe.com/trust/compliance/adobe-ccf.html"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary/70 hover:text-primary hover:underline"
            >
              Adobe CCF Open Source
            </a>
            {' '}under{' '}
            <a
              href="https://creativecommons.org/licenses/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary/70 hover:text-primary hover:underline"
            >
              Creative Commons License
            </a>
            .
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(control.mappings).map(([fwId, refs]) => {
              // Safely get framework config - may not exist for all mapped frameworks
              let fwConfig;
              try { fwConfig = getFrameworkConfig(fwId); } catch { fwConfig = null; }
              const fwName = fwConfig?.name || fwId;
              return (
                <div key={fwId} className="rounded-lg border border-border bg-card p-3 space-y-2">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    {fwConfig ? (
                      <a
                        href={`/frameworks/${fwId}`}
                        className="hover:text-primary hover:underline"
                      >
                        {fwName}
                      </a>
                    ) : (
                      fwName
                    )}
                    <Badge variant="outline" className="text-xs font-normal">
                      {refs.length}
                    </Badge>
                  </h3>
                  <div className="flex flex-wrap gap-1">
                    {refs.slice(0, 6).map((ref) => {
                      const href = fwConfig ? `/frameworks/${fwId}/${slugify(ref)}` : null;
                      const badge = (
                        <Badge
                          key={ref}
                          variant="secondary"
                          className="text-xs font-mono hover:bg-secondary/80 transition-colors"
                        >
                          {ref}
                        </Badge>
                      );
                      return href ? (
                        <a key={ref} href={href} className="inline-block">
                          {badge}
                        </a>
                      ) : (
                        badge
                      );
                    })}
                    {refs.length > 6 && (
                      <Badge variant="outline" className="text-xs text-muted-foreground">
                        +{refs.length - 6} more
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Relevant Technologies */}
      {(() => {
        const techGuides = getTechnologiesForControl(control.control_id, frameworkId);
        if (techGuides.length === 0) return null;

        return (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <span className="text-primary">{'>'}</span>
              Relevant Technologies
            </h2>
            <p className="text-sm text-muted-foreground">
              Technology-specific guidance with authoritative sources and verification commands.
            </p>
            <div className="flex flex-wrap gap-2">
              {techGuides.map((tech) => (
                <a
                  key={tech.id}
                  href={getTechnologyPath(tech)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-border bg-card hover:bg-muted/50 hover:border-primary/50 transition-all"
                >
                  <span className="text-sm font-medium">{tech.name}</span>
                  <svg
                    className="w-3.5 h-3.5 text-muted-foreground"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                  </svg>
                </a>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Supplemental Guidance (NIST only) */}
      {isNistControl(control) && control.supplemental_guidance && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            Supplemental Guidance
          </h2>
          <Card className="bg-muted/50 border-border py-3">
            <CardContent>
              <FormattedProse text={control.supplemental_guidance} />
            </CardContent>
          </Card>
        </section>
      )}

      {/* Related Controls */}
      {control.related_controls && control.related_controls.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            {frameworkId === 'fedramp-20x-ksi'
              ? 'NIST 800-53 Controls'
              : `Related ${config.id === 'pci-dss-v4' ? 'Requirements' : 'Controls'}`}
          </h2>
          <div className="flex flex-wrap gap-2">
            {control.related_controls.map((relatedId) => {
              // FedRAMP KSI links to NIST 800-53 controls
              const linkPath = frameworkId === 'fedramp-20x-ksi'
                ? `/frameworks/nist-800-53-r5/${slugify(relatedId)}`
                : `${basePath}/${frameworkId}/${slugify(relatedId)}`;

              return (
                <a
                  key={relatedId}
                  href={linkPath}
                  className="inline-block"
                >
                  <Badge variant="outline" className="font-mono hover:bg-muted transition-colors uppercase">
                    {relatedId}
                  </Badge>
                </a>
              );
            })}
          </div>
        </section>
      )}

      {/* FRMR Requirements (FedRAMP 20x KSI only — AFR family) */}
      {isFedRampKSIControl(control) && (() => {
        const requirements = getKSIRequirements(control.control_id);
        return requirements ? <KSIRequirements requirements={requirements} /> : null;
      })()}

      {/* Trust Center Components (FedRAMP 20x KSI only) */}
      {isFedRampKSIControl(control) && (() => {
        const trustCenterComponents = getTrustCenterComponents(control.control_id);
        const insight = getImplementationInsight(control.control_id);
        return trustCenterComponents ? (
          <TrustCenterComponents components={trustCenterComponents} implementationInsight={insight} />
        ) : null;
      })()}

      {/* KSI Programmatic Queries (FedRAMP 20x KSI only) */}
      {isFedRampKSIControl(control) && (() => {
        const queries = getKSIProgrammaticQueries(control.control_id);
        return queries ? <KSIProgrammaticQueries queries={queries} /> : null;
      })()}

      {/* Assessment Interview Topics */}
      {control.assessment_questions && control.assessment_questions.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            {isFedRampKSIControl(control) ? '20x Assessment Focus Areas' : 'Assessment Interview Topics'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isFedRampKSIControl(control) ? 'Aligned with FedRAMP 20x Phase Two assessment methodology' : 'Questions assessors commonly ask'}
          </p>
          <Card className="bg-amber-500/5 border-amber-500/20">
            <CardContent className="space-y-6">
              {control.assessment_questions.map((group) => (
                <div key={group.category}>
                  <h3 className="font-semibold text-sm mb-2">{group.category}:</h3>
                  <ul className="space-y-2 ml-1">
                    {group.questions.map((q, j) => (
                      <li key={j} className="text-sm text-foreground/90 flex gap-2">
                        <span className="text-amber-600 dark:text-amber-400 shrink-0">•</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      {/* Update History (FedRAMP 20x KSI only) */}
      {isFedRampKSIControl(control) && control.updated && control.updated.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Update History</h2>
          <div className="space-y-1">
            {control.updated.map((entry, i) => (
              <div key={i} className="flex gap-3 text-xs text-muted-foreground">
                <span className="font-mono shrink-0">{entry.date}</span>
                <span>{entry.comment}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ask AI Section */}
      <AskAISection
        frameworkId={frameworkId}
        controlId={control.control_id}
        quickQuestions={frameworkId === 'fedramp-20x-ksi' ? [
          `Show assessment focus areas and CLI commands for ${control.control_id}`,
          `Generate a trust center layout for ${control.control_id}`,
          `How does ${control.control_id} map to NIST 800-53 controls?`,
        ] : [
          'How does this control map to other frameworks?',
          'What evidence is needed for compliance?',
          'Show related controls across frameworks',
        ]}
      />

      {/* Footer navigation */}
      {neighbors ? (
        <ControlNavFooter
          neighbors={neighbors}
          frameworkId={frameworkId}
          family={control.family}
          familyLabel={config.familyLabel}
          basePath={basePath}
          controlTerm={config.id === 'pci-dss-v4' ? 'requirements' : 'controls'}
          scope={navScope}
          onScopeChange={handleScopeChange}
        />
      ) : (
        <footer className="pt-8 border-t border-border">
          <div className="flex items-center justify-between text-sm">
            <a
              href={`${basePath}/${frameworkId}`}
              className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-2"
            >
              <span>←</span>
              <span>Back to all {config.id === 'pci-dss-v4' ? 'requirements' : 'controls'}</span>
            </a>
            <span className="text-muted-foreground font-mono text-xs">
              {config.familyLabel} {control.family}
            </span>
          </div>
        </footer>
      )}
    </article>
  );
}
