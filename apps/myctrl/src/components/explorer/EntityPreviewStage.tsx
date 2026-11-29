import * as React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CommandBlock } from '@/components/ui/CommandBlock';
import { TermPopover } from '@/components/ui/term-popover';
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar';
import { slugifyControlId } from '@/lib/slugify';
import {
  buildFollowUpSuggestions,
  compareEntities,
} from '@/lib/compliance-explorer/brief-builder';
import type {
  ExplorerEntity,
  FamilyEntity,
  FedRamp20xExplorerIndex,
  FRMRProcessEntity,
  KSIEntity,
  ParsedComposerState,
  TopicMatch,
} from '@/lib/compliance-explorer/types';
import type { TokenInputValue } from '@/components/ui/token-input';
import { getAccentStyle } from './accent-styles';
import {
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Layers,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface EntityPreviewStageProps {
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onApplyPrompt: (value: TokenInputValue) => void;
  onInsertEntity: (entity: ExplorerEntity) => void;
}

const COMPARE_TAB = '__compare__';

function highlightTextWithTopics(text: string, topics: TopicMatch[]): React.ReactNode {
  if (!text || topics.length === 0) return text;
  const terms = Array.from(
    new Set(
      topics
        .map((t) => t.matchedText.trim())
        .filter((t) => t.length >= 3),
    ),
  );
  if (terms.length === 0) return text;

  const escaped = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');
  const parts = text.split(regex);
  const lowerSet = new Set(terms.map((t) => t.toLowerCase()));

  return parts.map((part, idx) =>
    lowerSet.has(part.toLowerCase()) ? (
      <mark
        key={idx}
        className="rounded-sm bg-amber-400/25 px-0.5 text-foreground underline decoration-amber-500/80 decoration-2 underline-offset-2"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

interface BarColumn {
  label: string;
  value: number;
  max: number;
  hint?: string;
  active?: boolean;
}

function MiniBarChart({
  bars,
  barClass,
  caption,
  subcaption,
}: {
  bars: BarColumn[];
  barClass: string;
  caption: string;
  subcaption: string;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2 pt-3">
        {bars.map((bar) => {
          const pct = bar.max > 0 ? Math.max(12, Math.round((bar.value / bar.max) * 100)) : 12;
          return (
            <div
              key={bar.label}
              className="group flex flex-1 flex-col items-center gap-1.5 min-w-0"
              title={bar.hint || `${bar.label}: ${bar.value}`}
            >
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {bar.value}
              </span>
              <div className="flex h-16 w-full items-end rounded-md bg-muted/40 p-0.5">
                <div
                  className={cn(
                    'w-full rounded-sm transition-all duration-300',
                    bar.active ? barClass : 'bg-muted-foreground/35',
                  )}
                  style={{ height: `${bar.value === 0 ? 10 : pct}%` }}
                />
              </div>
              <span className="truncate w-full text-center font-mono text-[10px] text-muted-foreground">
                {bar.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="border-t border-border/60 pt-2">
        <div className="text-xs font-semibold text-foreground">{caption}</div>
        <div className="text-[11px] text-muted-foreground">{subcaption}</div>
      </div>
    </div>
  );
}

function EntityIdentityHeader({ entity }: { entity: ExplorerEntity }) {
  const accent = getAccentStyle(entity.accent);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <span
          className={cn(
            'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs font-semibold',
            accent.badge,
          )}
        >
          {entity.code}
        </span>
        <h3 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
          {entity.title}
        </h3>
        <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
          {entity.subtitle}
        </span>
        {entity.kind === 'ksi' && entity.fka && (
          <span className="rounded border border-border/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            fka {entity.fka}
          </span>
        )}
      </div>
      <a
        href={entity.url}
        className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors shrink-0"
      >
        <span>Open full reference</span>
        <ArrowUpRight className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

function KSIDetailCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: KSIEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const accent = getAccentStyle(entity.accent);
  const [showQueries, setShowQueries] = React.useState(parsed.command === 'evidence');
  const [showTrustCenter, setShowTrustCenter] = React.useState(false);

  React.useEffect(() => {
    setShowQueries(parsed.command === 'evidence');
  }, [parsed.command]);

  const totalQuestions = entity.assessmentQuestions.reduce(
    (sum, group) => sum + group.questions.length,
    0,
  );
  const highlightOverview = parsed.highlightedSections.has('overview');
  const highlightMetrics = parsed.highlightedSections.has('metrics');
  const highlightEvidence = parsed.highlightedSections.has('evidence');

  const chartBars: BarColumn[] = [
    {
      label: 'CLI Tools',
      value: entity.tools.length,
      max: Math.max(5, entity.tools.length),
      hint: `${entity.tools.length} programmatic verification tools`,
      active: true,
    },
    {
      label: 'Trust Ctr',
      value: entity.trustCenterComponents.length,
      max: Math.max(5, entity.trustCenterComponents.length),
      hint: `${entity.trustCenterComponents.length} Trust Center components`,
      active: entity.trustCenterComponents.length > 0,
    },
    {
      label: '800-53',
      value: entity.relatedControls.length,
      max: Math.max(12, entity.relatedControls.length),
      hint: `${entity.relatedControls.length} related NIST 800-53 Rev 5 controls`,
      active: entity.relatedControls.length > 0,
    },
    {
      label: 'Prompts',
      value: totalQuestions,
      max: Math.max(16, totalQuestions),
      hint: `${totalQuestions} 3PAO interview questions`,
      active: totalQuestions > 0,
    },
  ];

  return (
    <div className="space-y-3">
      {/* Top full-width requirement card */}
      <Card
        className={cn(
          'border-border/80 bg-card/90 transition-all',
          highlightOverview && 'border-amber-500/70 ring-1 ring-amber-500/30',
        )}
      >
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Key Security Indicator
            </span>
            <div className="flex items-center gap-1.5">
              {entity.impactLow && (
                <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
                  Low
                </Badge>
              )}
              {entity.impactModerate && (
                <Badge variant="outline" className="text-[10px] font-mono border-amber-500/40 text-amber-700 dark:text-amber-300">
                  Moderate
                </Badge>
              )}
              {entity.updated[0] && (
                <span className="font-mono text-[11px] text-muted-foreground">
                  Updated {entity.updated[0].date}
                </span>
              )}
            </div>
          </div>

          <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
            {highlightTextWithTopics(entity.description, parsed.topics)}
          </p>

          {entity.implementationInsight && (
            <div className="rounded-lg border border-border/60 bg-muted/45 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">Mature 20x pattern: </span>
              {highlightTextWithTopics(entity.implementationInsight, parsed.topics)}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bottom 2-column bento */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Bottom-left: Crosswalk & FRMR Links */}
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            highlightMetrics && 'border-amber-500/70 ring-1 ring-amber-500/30',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Crosswalk & Scope
              </span>
              <a
                href={entity.familyUrl}
                className="font-mono text-[11px] text-primary hover:underline"
              >
                {entity.familyCode} family &rarr;
              </a>
            </div>

            <div className="divide-y divide-border/50 text-xs">
              <div className="flex items-center justify-between py-1.5">
                <span className="text-muted-foreground">NIST SP 800-53 Rev 5</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {entity.relatedControls.length} controls
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-muted-foreground">FRMR Processes</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {entity.linkedProcessCodes.length} linked
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-muted-foreground">Assessment Questions</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {totalQuestions} across {entity.assessmentQuestions.length} areas
                </span>
              </div>
            </div>

            {entity.relatedControls.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Mapped NIST 800-53 controls
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entity.relatedControls.slice(0, 12).map((ctrl) => (
                    <a
                      key={ctrl}
                      href={`/frameworks/nist-800-53-r5/${slugifyControlId(ctrl)}`}
                      className="rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                    >
                      {ctrl.toUpperCase()}
                    </a>
                  ))}
                  {entity.relatedControls.length > 12 && (
                    <span className="px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      +{entity.relatedControls.length - 12} more
                    </span>
                  )}
                </div>
              </div>
            )}

            {(entity.linkedProcessCodes.length > 0 || entity.glossaryTerms.length > 0) && (
              <div className="space-y-1.5 pt-1 border-t border-border/50">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Linked FRMR rules & defined terms
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entity.linkedProcessCodes.map((procCode) => {
                    const proc = index.byId.get(`FRMR-${procCode}`);
                    if (!proc) return null;
                    return (
                      <button
                        key={proc.id}
                        type="button"
                        onClick={() => onInsertEntity(proc)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary hover:bg-primary/20 transition-colors"
                        title={`Add ${proc.code} (${proc.title}) token`}
                      >
                        <span>+ {proc.code}</span>
                      </button>
                    );
                  })}
                  {entity.glossaryTerms.map((term) => (
                    <TermPopover key={term.id} term={term}>
                      {term.term}
                    </TermPopover>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Bottom-right: Evidence & Validation Chart */}
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            highlightEvidence && 'border-amber-500/80 ring-2 ring-amber-500/35',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Evidence & Validation Coverage
              </span>
              {highlightEvidence && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                >
                  Topic matched
                </Badge>
              )}
            </div>

            <MiniBarChart
              bars={chartBars}
              barClass={accent.bar}
              caption={`${entity.tools.length} CLI verification tools · ${entity.trustCenterComponents.length} Trust Center artifacts`}
              subcaption={
                entity.tools.length > 0
                  ? `Platforms: ${entity.tools.map((t) => t.name).join(', ')}`
                  : 'Trust Center and 3PAO validation coverage'
              }
            />

            <div className="flex flex-wrap gap-2 pt-1">
              {entity.tools.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowQueries((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2.5 py-1 text-xs font-medium text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span>CLI Queries ({entity.tools.length})</span>
                  {showQueries ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
              {entity.trustCenterComponents.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTrustCenter((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2.5 py-1 text-xs font-medium text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Trust Center ({entity.trustCenterComponents.length})</span>
                  {showTrustCenter ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Expandable Programmatic CLI Queries */}
      {showQueries && entity.tools.length > 0 && (
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" />
                Programmatic Validation Queries ({entity.code})
              </h4>
            </div>
            <Tabs defaultValue={entity.tools[0].id} className="space-y-3">
              <TabsList className="h-auto flex-wrap justify-start gap-1 bg-muted/60 p-1">
                {entity.tools.map((tool) => (
                  <TabsTrigger key={tool.id} value={tool.id} className="text-xs px-2.5 py-1">
                    {tool.name}
                  </TabsTrigger>
                ))}
              </TabsList>
              {entity.tools.map((tool) => (
                <TabsContent key={tool.id} value={tool.id} className="space-y-2.5 mt-0">
                  {tool.commands.map((cmd, idx) => (
                    <CommandBlock
                      key={idx}
                      description={cmd.description}
                      command={cmd.command}
                    />
                  ))}
                </TabsContent>
              ))}
            </Tabs>
          </CardContent>
        </Card>
      )}

      {/* Expandable Trust Center Artifacts */}
      {showTrustCenter && entity.trustCenterComponents.length > 0 && (
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              Trust Center Components ({entity.code})
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {entity.trustCenterComponents.map((comp) => (
                <div
                  key={comp.name}
                  className="rounded-lg border border-border/70 bg-background/70 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{comp.name}</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {comp.category}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {comp.description}
                  </p>
                  {comp.validationHint && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      {comp.validationHint}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FRMRProcessCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: FRMRProcessEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const accent = getAccentStyle(entity.accent);
  const [keywordFilter, setKeywordFilter] = React.useState<'ALL' | 'MUST' | 'SHOULD' | 'MAY'>('ALL');
  const highlightOverview = parsed.highlightedSections.has('overview');
  const highlightMetrics = parsed.highlightedSections.has('metrics');
  const highlightEvidence = parsed.highlightedSections.has('evidence');

  const maxCount = Math.max(
    1,
    entity.counts.MUST,
    entity.counts['MUST NOT'],
    entity.counts.SHOULD,
    entity.counts.MAY,
  );

  const chartBars: BarColumn[] = [
    { label: 'MUST', value: entity.counts.MUST, max: maxCount, active: true },
    { label: 'MUST NOT', value: entity.counts['MUST NOT'], max: maxCount, active: entity.counts['MUST NOT'] > 0 },
    { label: 'SHOULD', value: entity.counts.SHOULD, max: maxCount, active: entity.counts.SHOULD > 0 },
    { label: 'SHOULD NOT', value: entity.counts['SHOULD NOT'], max: maxCount, active: entity.counts['SHOULD NOT'] > 0 },
    { label: 'MAY', value: entity.counts.MAY, max: maxCount, active: entity.counts.MAY > 0 },
  ];

  const filteredRequirements = React.useMemo(() => {
    const queryLower = parsed.topics.map((t) => t.matchedText.toLowerCase());
    const base =
      keywordFilter === 'ALL'
        ? entity.requirements
        : entity.requirements.filter((r) => r.keyword.startsWith(keywordFilter));

    if (queryLower.length === 0) return base;

    return [...base].sort((a, b) => {
      const aScore = queryLower.filter((q) => a.statement.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)).length;
      const bScore = queryLower.filter((q) => b.statement.toLowerCase().includes(q) || b.name.toLowerCase().includes(q)).length;
      return bScore - aScore;
    });
  }, [entity.requirements, keywordFilter, parsed.topics]);

  const topMust = entity.requirements.find((r) => r.keyword === 'MUST') || entity.requirements[0];

  return (
    <div className="space-y-3">
      <Card
        className={cn(
          'border-border/80 bg-card/90 transition-all',
          highlightOverview && 'border-amber-500/70 ring-1 ring-amber-500/30',
        )}
      >
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              FedRAMP FRMR Process
            </span>
            <Badge variant="outline" className="font-mono text-[11px]">
              {entity.requirements.length} total requirements
            </Badge>
          </div>
          <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
            {highlightTextWithTopics(entity.description, parsed.topics)}
          </p>
          {topMust && (
            <div className="rounded-lg border border-border/60 bg-muted/45 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <span className="font-mono font-semibold text-foreground">{topMust.id} ({topMust.keyword}): </span>
              {highlightTextWithTopics(topMust.statement, parsed.topics)}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Bottom-left: Linked KSIs & Requirement filter */}
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            highlightMetrics && 'border-amber-500/70 ring-1 ring-amber-500/30',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Linked KSIs & Defined Terms
            </span>
            <div className="flex flex-wrap gap-1.5">
              {entity.linkedKsiIds.map((ksiId) => {
                const ksi = index.byId.get(ksiId);
                if (!ksi) return null;
                return (
                  <button
                    key={ksi.id}
                    type="button"
                    onClick={() => onInsertEntity(ksi)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary hover:bg-primary/20 transition-colors"
                    title={`Add ${ksi.code} (${ksi.title}) token`}
                  >
                    + {ksi.code}
                  </button>
                );
              })}
            </div>
            {entity.glossaryTerms.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Referenced FRD terms ({entity.glossaryTerms.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entity.glossaryTerms.slice(0, 10).map((term) => (
                    <TermPopover key={term.id} term={term}>
                      {term.term}
                    </TermPopover>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Bottom-right: RFC 2119 Breakdown Chart */}
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            highlightEvidence && 'border-amber-500/80 ring-2 ring-amber-500/35',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              RFC 2119 Clause Distribution
            </span>
            <MiniBarChart
              bars={chartBars}
              barClass={accent.bar}
              caption={`${entity.counts.MUST + entity.counts['MUST NOT']} mandatory · ${entity.counts.SHOULD + entity.counts['SHOULD NOT']} recommended`}
              subcaption="Filter requirement clauses below by RFC 2119 keyword"
            />
          </CardContent>
        </Card>
      </div>

      {/* Requirement Clauses Browser */}
      <Card className="border-border/80 bg-card/90">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {entity.code} Clauses ({filteredRequirements.length})
            </span>
            <div className="flex flex-wrap gap-1">
              {(['ALL', 'MUST', 'SHOULD', 'MAY'] as const).map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => setKeywordFilter(kw)}
                  className={cn(
                    'cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors',
                    keywordFilter === kw
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto pr-1 scrollbar-thin">
            {filteredRequirements.map((req) => (
              <div
                key={req.id}
                className="rounded-lg border border-border/70 bg-background/70 px-3 py-2.5 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-foreground">{req.id}</span>
                  <span className="font-medium text-foreground/90">{req.name}</span>
                  <Badge variant="outline" className="ml-auto font-mono text-[10px] py-0">
                    {req.keyword}
                  </Badge>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {highlightTextWithTopics(req.statement, parsed.topics)}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function FamilyDetailCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: FamilyEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const accent = getAccentStyle(entity.accent);
  const memberKsis = entity.ksiIds
    .map((id) => index.byId.get(id))
    .filter((k): k is KSIEntity => Boolean(k && k.kind === 'ksi'));

  const chartBars: BarColumn[] = memberKsis.slice(0, 8).map((k) => ({
    label: k.code.split('-').pop() || k.code,
    value: k.tools.length + k.trustCenterComponents.length,
    max: 10,
    hint: `${k.code}: ${k.tools.length} CLI tools, ${k.trustCenterComponents.length} Trust Center components`,
    active: true,
  }));

  return (
    <div className="space-y-3">
      <Card className="border-border/80 bg-card/90">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              FedRAMP 20x Family
            </span>
            <Badge variant="outline" className="font-mono text-[11px]">
              {memberKsis.length} indicators
            </Badge>
          </div>
          <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
            {highlightTextWithTopics(entity.description, parsed.topics)}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {memberKsis.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => onInsertEntity(k)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2.5 py-1 text-xs font-mono text-foreground hover:border-primary/50 hover:text-primary transition-colors"
              >
                <span>+ {k.code}</span>
                <span className="font-sans text-muted-foreground">· {k.title}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Aggregated NIST 800-53 Coverage
            </span>
            <div className="flex flex-wrap gap-1.5">
              {entity.relatedControls.slice(0, 14).map((ctrl) => (
                <a
                  key={ctrl}
                  href={`/frameworks/nist-800-53-r5/${slugifyControlId(ctrl)}`}
                  className="rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                >
                  {ctrl.toUpperCase()}
                </a>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Evidence Footprint Across KSIs
            </span>
            <MiniBarChart
              bars={chartBars}
              barClass={accent.bar}
              caption={`${entity.totalTools} CLI tools · ${entity.totalTrustCenterComponents} Trust Center items`}
              subcaption="Click any KSI badge above to drill into commands & FRMR links"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function CompareView({
  entities,
  index,
}: {
  entities: ExplorerEntity[];
  index: FedRamp20xExplorerIndex;
}) {
  const [leftId, setLeftId] = React.useState(entities[0]?.id ?? '');
  const [rightId, setRightId] = React.useState(entities[1]?.id ?? '');

  React.useEffect(() => {
    const resolvedLeftId = entities.some((e) => e.id === leftId)
      ? leftId
      : (entities[0]?.id ?? '');
    if (resolvedLeftId !== leftId) {
      setLeftId(resolvedLeftId);
    }
    if (!entities.some((e) => e.id === rightId) || rightId === resolvedLeftId) {
      const alt = entities.find((e) => e.id !== resolvedLeftId);
      setRightId(alt?.id ?? '');
    }
  }, [entities, leftId, rightId]);

  const left = entities.find((e) => e.id === leftId) ?? entities[0];
  const right =
    entities.find((e) => e.id === rightId && e.id !== left?.id) ??
    entities.find((e) => e.id !== left?.id);
  if (!left || !right) return null;

  const cmp = compareEntities(left, right, index);

  return (
    <div className="space-y-3">
      {entities.length > 2 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Comparing:</span>
          <select
            aria-label="Left comparison entity"
            value={left.id}
            onChange={(e) => {
              const nextLeft = e.target.value;
              if (nextLeft === right.id) {
                setRightId(left.id);
              }
              setLeftId(nextLeft);
            }}
            className="rounded-md border border-border bg-card px-2 py-1 font-mono text-xs text-foreground"
          >
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.code} · {e.title}
              </option>
            ))}
          </select>
          <span className="text-muted-foreground">vs</span>
          <select
            aria-label="Right comparison entity"
            value={right.id}
            onChange={(e) => {
              const nextRight = e.target.value;
              if (nextRight === left.id) {
                setLeftId(right.id);
              }
              setRightId(nextRight);
            }}
            className="rounded-md border border-border bg-card px-2 py-1 font-mono text-xs text-foreground"
          >
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.code} · {e.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Side-by-side summary metrics */}
      <Card className="border-border/80 bg-card/90">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2 border-b border-border/60">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className={cn('font-mono text-xs', getAccentStyle(left.accent).badge)}>
                  {left.code}
                </Badge>
                <span className="font-semibold text-sm text-foreground">{left.title}</span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{left.description}</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className={cn('font-mono text-xs', getAccentStyle(right.accent).badge)}>
                  {right.code}
                </Badge>
                <span className="font-semibold text-sm text-foreground">{right.title}</span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{right.description}</p>
            </div>
          </div>

          <div className="divide-y divide-border/50 text-xs">
            {cmp.metricRows.map((row) => (
              <div
                key={row.label}
                className={cn(
                  'grid grid-cols-1 sm:grid-cols-3 gap-2 py-2',
                  row.highlight && 'bg-amber-500/5 rounded px-1.5',
                )}
              >
                <span className="font-medium text-muted-foreground">{row.label}</span>
                <span className="font-mono text-foreground">{row.leftValue}</span>
                <span className="font-mono text-foreground">{row.rightValue}</span>
              </div>
            ))}
          </div>

          {/* Shared Controls & Tooling */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-border/50">
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Shared NIST 800-53 Controls ({cmp.sharedControls.length})
              </div>
              {cmp.sharedControls.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {cmp.sharedControls.map((ctrl) => (
                    <a
                      key={ctrl}
                      href={`/frameworks/nist-800-53-r5/${slugifyControlId(ctrl)}`}
                      className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 hover:underline"
                    >
                      {ctrl.toUpperCase()}
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No directly overlapping 800-53 IDs.</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Shared Tooling & Terms
              </div>
              <div className="flex flex-wrap gap-1.5">
                {cmp.sharedToolNames.map((tool) => (
                  <Badge key={tool} variant="secondary" className="text-[11px]">
                    {tool}
                  </Badge>
                ))}
                {cmp.sharedTerms.map((term) => (
                  <TermPopover key={term.id} term={term}>
                    {term.term}
                  </TermPopover>
                ))}
                {cmp.sharedToolNames.length === 0 && cmp.sharedTerms.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    Distinct platforms and terminology.
                  </span>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function EntityPreviewStage({
  parsed,
  index,
  onApplyPrompt,
  onInsertEntity,
}: EntityPreviewStageProps) {
  const { entities, glossaryTerms } = parsed;
  const canCompare = entities.length >= 2;
  const isCompareMode = parsed.command === 'compare' && canCompare;
  const [activeTab, setActiveTab] = React.useState<string>(() =>
    isCompareMode ? COMPARE_TAB : entities[0]?.id ?? '',
  );
  const prevCompareModeRef = React.useRef(isCompareMode);

  React.useEffect(() => {
    const enteredCompareMode = isCompareMode && !prevCompareModeRef.current;
    prevCompareModeRef.current = isCompareMode;

    if (enteredCompareMode) {
      setActiveTab(COMPARE_TAB);
      return;
    }

    setActiveTab((prev) => {
      if (prev === COMPARE_TAB) {
        return canCompare ? COMPARE_TAB : entities[0]?.id ?? '';
      }
      if (prev && entities.some((e) => e.id === prev)) {
        return prev;
      }
      return isCompareMode ? COMPARE_TAB : entities[0]?.id ?? '';
    });
  }, [canCompare, entities, isCompareMode]);

  const followUps = React.useMemo(
    () => buildFollowUpSuggestions(parsed, index),
    [index, parsed],
  );

  const selectedEntity =
    entities.find((e) => e.id === activeTab) ?? entities[0] ?? undefined;

  return (
    <div className="space-y-4">
      {/* Multi-entity tab bar when 2+ entities or when at least 1 entity exists */}
      {entities.length > 0 && (
        <div className="space-y-4">
          {entities.length > 1 ? (
            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList className="h-auto flex-wrap justify-start gap-1 bg-muted/60 p-1">
                  {entities.map((entity) => {
                    const accent = getAccentStyle(entity.accent);
                    return (
                      <TabsTrigger
                        key={entity.id}
                        value={entity.id}
                        className="text-xs px-2.5 py-1 gap-1.5"
                      >
                        <span className={cn('h-2 w-2 rounded-full', accent.dot)} />
                        <span className="font-mono">{entity.code}</span>
                      </TabsTrigger>
                    );
                  })}
                  {canCompare && (
                    <TabsTrigger value={COMPARE_TAB} className="text-xs px-2.5 py-1 gap-1.5">
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      <span>Compare</span>
                    </TabsTrigger>
                  )}
                </TabsList>
              </div>

              {entities.map((entity) => (
                <TabsContent key={entity.id} value={entity.id} className="space-y-3 mt-0">
                  <EntityIdentityHeader entity={entity} />
                  {entity.kind === 'ksi' && (
                    <KSIDetailCards
                      entity={entity}
                      parsed={parsed}
                      index={index}
                      onInsertEntity={onInsertEntity}
                    />
                  )}
                  {entity.kind === 'frmr-process' && (
                    <FRMRProcessCards
                      entity={entity}
                      parsed={parsed}
                      index={index}
                      onInsertEntity={onInsertEntity}
                    />
                  )}
                  {entity.kind === 'family' && (
                    <FamilyDetailCards
                      entity={entity}
                      parsed={parsed}
                      index={index}
                      onInsertEntity={onInsertEntity}
                    />
                  )}
                </TabsContent>
              ))}

              {canCompare && (
                <TabsContent value={COMPARE_TAB} className="mt-0">
                  <CompareView entities={entities} index={index} />
                </TabsContent>
              )}
            </Tabs>
          ) : (
            selectedEntity && (
              <div className="space-y-3">
                <EntityIdentityHeader entity={selectedEntity} />
                {selectedEntity.kind === 'ksi' && (
                  <KSIDetailCards
                    entity={selectedEntity}
                    parsed={parsed}
                    index={index}
                    onInsertEntity={onInsertEntity}
                  />
                )}
                {selectedEntity.kind === 'frmr-process' && (
                  <FRMRProcessCards
                    entity={selectedEntity}
                    parsed={parsed}
                    index={index}
                    onInsertEntity={onInsertEntity}
                  />
                )}
                {selectedEntity.kind === 'family' && (
                  <FamilyDetailCards
                    entity={selectedEntity}
                    parsed={parsed}
                    index={index}
                    onInsertEntity={onInsertEntity}
                  />
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* Matched FRD Glossary Terms Strip */}
      {glossaryTerms.length > 0 && (
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            parsed.highlightedSections.has('glossary') &&
              'border-amber-500/60 ring-1 ring-amber-500/25',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-amber-500" />
                Matched FRD Defined Terms ({glossaryTerms.length})
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {glossaryTerms.slice(0, 6).map((term) => (
                <div
                  key={term.id}
                  className="rounded-lg border border-border/70 bg-background/70 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{term.term}</span>
                    <span className="font-mono text-[10px] text-primary">{term.id}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{term.definition}</p>
                  {term.note && (
                    <p className="text-[11px] text-muted-foreground/85 border-t border-border/40 pt-1">
                      {term.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Prompt suggestions when only topics matched without an entity */}
      {entities.length === 0 && parsed.topics.length > 0 && (
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Layers className="h-4 w-4 text-primary shrink-0" />
              <span>
                Topic detected in your query. Type <kbd className="rounded border border-border px-1 font-mono text-[10px]">@</kbd> or a KSI code like <code className="font-mono text-foreground">KSI-IAM-APM</code> or <code className="font-mono text-foreground">VDR</code> to attach live control cards.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Follow-up Suggestion Chips */}
      {followUps.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Toolbar aria-label="Suggested follow-up compliance queries" className="flex-wrap">
            {followUps.map((chip) => (
              <ToolbarButton
                key={chip.id}
                type="button"
                onClick={() => onApplyPrompt(chip.value)}
              >
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>{chip.label}</span>
              </ToolbarButton>
            ))}
          </Toolbar>
          <span className="font-mono text-[11px] text-muted-foreground ml-auto">
            FedRAMP 20x Consolidated Rules · Instant local preview ($0 AI)
          </span>
        </div>
      )}
    </div>
  );
}
