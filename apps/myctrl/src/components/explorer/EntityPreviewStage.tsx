import * as React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CommandBlock } from '@/components/ui/CommandBlock';
import { TermPopover } from '@/components/ui/term-popover';
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar';
import { FedRamp20xClassPopover } from '@/components/controls/FedRamp20xClassClarification';
import {
  getFedRamp20xBadgeLabel,
  getFedRamp20xBadgeTooltip,
} from '@/data/fedramp-20x-class-guidance';
import { slugifyControlId } from '@/lib/slugify';
import { frameworkComparisonUrl, MAX_COMPARISON_FRAMEWORKS } from '@/lib/compliance-explorer/framework-comparison';
import {
  buildFollowUpSuggestions,
  compareEntities,
  resolveComparePair,
  resolveControlRef,
} from '@/lib/compliance-explorer/brief-builder';
import type {
  ControlEntity,
  ExplorerEntity,
  FamilyEntity,
  FedRamp20xExplorerIndex,
  FrameworkEntity,
  FRMRProcessEntity,
  KSIEntity,
  ParsedComposerState,
  PlaybookEntity,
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
  Terminal,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface EntityPreviewStageProps {
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  comparePairIds?: [string, string] | null;
  onComparePairChange?: (pair: [string, string]) => void;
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
            <div className="flex flex-wrap items-center gap-1.5">
              {entity.impactLow && (
                <Badge
                  variant="outline"
                  title={getFedRamp20xBadgeTooltip('LOW')}
                  className="text-[10px] font-mono border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                >
                  {getFedRamp20xBadgeLabel('LOW', 'full')}
                </Badge>
              )}
              {entity.impactModerate && (
                <Badge
                  variant="outline"
                  title={getFedRamp20xBadgeTooltip('MODERATE')}
                  className="text-[10px] font-mono border-amber-500/40 text-amber-700 dark:text-amber-300"
                >
                  {getFedRamp20xBadgeLabel('MODERATE', 'full')}
                </Badge>
              )}
              <FedRamp20xClassPopover
                impactLow={entity.impactLow}
                impactModerate={entity.impactModerate}
                align="right"
              />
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

interface RemoteFrameworkControl {
  control_id: string;
  title: string;
  family: string;
  description?: string;
}

interface RemoteFrameworkPayload {
  id: string;
  basePath?: string;
  controls: RemoteFrameworkControl[];
}

const frameworkControlsCache = new Map<string, RemoteFrameworkPayload>();
const frameworkControlsInFlight = new Map<string, Promise<RemoteFrameworkPayload>>();

function loadRemoteFrameworkControls(frameworkId: string): Promise<RemoteFrameworkPayload> {
  const cached = frameworkControlsCache.get(frameworkId);
  if (cached) return Promise.resolve(cached);

  const existing = frameworkControlsInFlight.get(frameworkId);
  if (existing) return existing;

  const promise = fetch(`/data/frameworks/${encodeURIComponent(frameworkId)}.json`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load controls (${res.status})`);
      }
      const payload = (await res.json()) as RemoteFrameworkPayload;
      if (!payload || !Array.isArray(payload.controls)) {
        throw new Error('Invalid framework control payload.');
      }
      frameworkControlsCache.set(frameworkId, payload);
      return payload;
    })
    .finally(() => {
      frameworkControlsInFlight.delete(frameworkId);
    });

  frameworkControlsInFlight.set(frameworkId, promise);
  return promise;
}

type RemoteControlsState =
  | { status: 'loading'; controls: null; error: null }
  | { status: 'ready'; controls: RemoteFrameworkControl[]; error: null }
  | { status: 'error'; controls: null; error: string };

function FrameworkDetailCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: FrameworkEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const accent = getAccentStyle(entity.accent);
  const [familyFilter, setFamilyFilter] = React.useState<string>('ALL');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [showAllControls, setShowAllControls] = React.useState(false);
  const [remoteState, setRemoteState] = React.useState<RemoteControlsState>(() => {
    const cached = frameworkControlsCache.get(entity.frameworkId);
    return cached
      ? { status: 'ready', controls: cached.controls, error: null }
      : { status: 'loading', controls: null, error: null };
  });

  React.useEffect(() => {
    setFamilyFilter('ALL');
    setSearchQuery('');
    setShowAllControls(false);

    const cached = frameworkControlsCache.get(entity.frameworkId);
    if (cached) {
      setRemoteState({ status: 'ready', controls: cached.controls, error: null });
      return;
    }

    let cancelled = false;
    setRemoteState({ status: 'loading', controls: null, error: null });

    void loadRemoteFrameworkControls(entity.frameworkId)
      .then((payload) => {
        if (!cancelled) {
          setRemoteState({ status: 'ready', controls: payload.controls, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRemoteState({
            status: 'error',
            controls: null,
            error: err instanceof Error ? err.message : 'Unable to load full control catalog.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [entity.frameworkId]);

  const remoteControls = remoteState.controls;
  const loadingControls = remoteState.status === 'loading';

  const topFamilies = React.useMemo(() => {
    const sorted = [...entity.families].sort((a, b) => b.count - a.count).slice(0, 6);
    const maxCount = Math.max(1, ...sorted.map((f) => f.count));
    return sorted.map((f) => ({
      label: f.code.length > 8 ? `${f.code.slice(0, 7)}..` : f.code,
      value: f.count,
      max: maxCount,
      hint: `${f.name}: ${f.count}`,
      active: f.count > 0,
    }));
  }, [entity.families]);

  const indexedControlsFallback = React.useMemo<RemoteFrameworkControl[]>(
    () =>
      index.controls
        .filter((c) => c.frameworkId === entity.frameworkId)
        .map((c) => ({
          control_id: c.controlId,
          title: c.title,
          family: c.family,
          description: c.description,
        })),
    [entity.frameworkId, index.controls],
  );

  const controlsSource = remoteControls ?? indexedControlsFallback;

  const filteredControls = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return controlsSource.filter((c) => {
      if (familyFilter !== 'ALL' && c.family !== familyFilter) return false;
      if (!q) return true;
      return (
        c.control_id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
      );
    });
  }, [controlsSource, familyFilter, searchQuery]);

  const visibleControls =
    showAllControls || searchQuery.trim().length > 0
      ? filteredControls
      : filteredControls.slice(0, 40);

  const linkedPlaybooks = entity.relatedPlaybookIds
    .map((id) => index.byId.get(`pb:${id}`))
    .filter((e): e is PlaybookEntity => Boolean(e && e.kind === 'playbook'));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Overview
              </span>
              <div className="flex flex-wrap gap-1">
                {entity.tags.slice(0, 3).map((tag) => (
                  <Badge key={tag} variant="outline" className="font-mono text-[10px] py-0">
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>

            <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
              {highlightTextWithTopics(entity.description, parsed.topics)}
            </p>

            {entity.crosswalkTargets.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-border/50">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground block">
                  Crosswalks
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {entity.crosswalkTargets.map((cw) => {
                    const targetEntity = index.byId.get(`fw:${cw.id}`);
                    if (targetEntity) {
                      return (
                        <button
                          key={cw.id}
                          type="button"
                          onClick={() => onInsertEntity(targetEntity)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                        >
                          <span>+ {cw.name}</span>
                        </button>
                      );
                    }
                    return (
                      <a
                        key={cw.id}
                        href={cw.href}
                        className="inline-flex items-center gap-1 rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      >
                        <span>{cw.name}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

            {linkedPlaybooks.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-border/50">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground block">
                  Playbooks
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {linkedPlaybooks.slice(0, 6).map((pb) => (
                    <button
                      key={pb.id}
                      type="button"
                      onClick={() => onInsertEntity(pb)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                    >
                      <span>+ {pb.code}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {entity.familyLabel} Breakdown
            </span>
            {topFamilies.length > 0 ? (
              <MiniBarChart
                bars={topFamilies}
                barClass={accent.bar}
                caption={`${entity.controlCount} ${entity.itemLabel} across ${entity.families.length} ${entity.familyLabel.toLowerCase()}`}
                subcaption={
                  entity.families.length > 6
                    ? `Showing top 6 ${entity.familyLabel.toLowerCase()}`
                    : `All ${entity.families.length} ${entity.familyLabel.toLowerCase()}`
                }
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                {entity.controlCount} {entity.itemLabel}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Interactive Control Browser (lazy-loaded on demand from /data/frameworks/[id].json) */}
      <Card className="border-border/80 bg-card/90">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {entity.itemLabel} ({filteredControls.length}
              {loadingControls && !remoteControls ? ' · loading...' : ''})
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Filter ${entity.code}...`}
              aria-label={`Filter ${entity.title} controls`}
              className="h-8 w-full sm:w-56 rounded-md border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
            />
          </div>

          {entity.families.length > 1 && (
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setFamilyFilter('ALL')}
                className={cn(
                  'cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors',
                  familyFilter === 'ALL'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                ALL
              </button>
              {entity.families.slice(0, 12).map((fam) => (
                <button
                  key={fam.code}
                  type="button"
                  onClick={() => setFamilyFilter(fam.code)}
                  className={cn(
                    'cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors',
                    familyFilter === fam.code
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                  )}
                  title={`${fam.name} (${fam.count})`}
                >
                  {fam.code}
                </button>
              ))}
            </div>
          )}

          {visibleControls.length > 0 ? (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1 scrollbar-thin">
              {visibleControls.map((ctrl) => {
                const ctrlEntity = index.byId.get(`ctrl:${entity.frameworkId}:${ctrl.control_id}`);
                const href = `${entity.basePath}/${entity.frameworkId}/${slugifyControlId(ctrl.control_id)}`;
                return (
                  <div
                    key={ctrl.control_id}
                    className="rounded-lg border border-border/70 bg-background/70 px-3 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={href}
                        className="font-mono font-semibold text-foreground hover:text-primary transition-colors"
                      >
                        {ctrl.control_id}
                      </a>
                      <span className="font-medium text-foreground/90">{ctrl.title}</span>
                      <div className="ml-auto flex items-center gap-1.5">
                        {ctrlEntity && (
                          <button
                            type="button"
                            onClick={() => onInsertEntity(ctrlEntity)}
                            className="cursor-pointer rounded border border-border/70 bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                            title={`Inspect ${ctrl.control_id}`}
                          >
                            + Inspect
                          </button>
                        )}
                        <a
                          href={href}
                          className="text-muted-foreground hover:text-primary transition-colors"
                          aria-label={`Open ${ctrl.control_id}`}
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                    {ctrl.description && (
                      <p className="text-muted-foreground leading-relaxed line-clamp-2">
                        {highlightTextWithTopics(ctrl.description, parsed.topics)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-2">
              {loadingControls
                ? `Loading ${entity.code} controls...`
                : remoteState.status === 'error'
                  ? `${remoteState.error} Showing indexed controls only.`
                  : 'No matching controls.'}
            </p>
          )}

          {!showAllControls &&
            searchQuery.trim().length === 0 &&
            filteredControls.length > visibleControls.length && (
              <button
                type="button"
                onClick={() => setShowAllControls(true)}
                className="cursor-pointer font-mono text-xs text-primary hover:underline"
              >
                Show all {filteredControls.length} controls
              </button>
            )}
        </CardContent>
      </Card>
    </div>
  );
}

function PlaybookDetailCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: PlaybookEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const accent = getAccentStyle(entity.accent);
  const [showCommands, setShowCommands] = React.useState(
    parsed.command === 'evidence' || entity.commands.length > 0,
  );

  React.useEffect(() => {
    if (parsed.command === 'evidence') {
      setShowCommands(true);
    }
  }, [parsed.command]);

  const mappingBars = React.useMemo(() => {
    const maxCount = Math.max(1, ...entity.controlMappings.map((m) => m.controlIds.length));
    return entity.controlMappings.slice(0, 6).map((m) => ({
      label: m.frameworkName.length > 10 ? `${m.frameworkName.slice(0, 9)}..` : m.frameworkName,
      value: m.controlIds.length,
      max: maxCount,
      hint: `${m.frameworkName}: ${m.controlIds.length} mapped controls`,
      active: m.controlIds.length > 0,
    }));
  }, [entity.controlMappings]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Hardening Playbook
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">
                {entity.category}
              </Badge>
            </div>
            <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
              {highlightTextWithTopics(entity.description, parsed.topics)}
            </p>
            {entity.sources.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-border/50">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground block">
                  Authoritative Sources
                </span>
                <ul className="space-y-1 text-xs">
                  {entity.sources.map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary transition-colors"
                      >
                        <span className="truncate">{src.title}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Framework Mappings
            </span>
            {mappingBars.length > 0 && (
              <MiniBarChart
                bars={mappingBars}
                barClass={accent.bar}
                caption={`${entity.controlMappings.length} mapped frameworks · ${entity.commands.length} verification commands`}
                subcaption="Click a mapped framework or control below to inspect"
              />
            )}
            <div className="space-y-2 pt-1">
              {entity.controlMappings.map((m) => {
                const fwEntity = index.byId.get(`fw:${m.frameworkId}`);
                return (
                  <div key={m.frameworkId} className="flex flex-wrap items-center gap-1.5 text-xs">
                    {fwEntity ? (
                      <button
                        type="button"
                        onClick={() => onInsertEntity(fwEntity)}
                        className="cursor-pointer rounded border border-border/70 bg-background px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      >
                        {m.frameworkName}
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                        {m.frameworkName}
                      </span>
                    )}
                    {m.controlIds.slice(0, 6).map((ctrlId) => {
                      const ctrlEntity = index.byId.get(`ctrl:${m.frameworkId}:${ctrlId}`);
                      if (ctrlEntity) {
                        return (
                          <button
                            key={ctrlId}
                            type="button"
                            onClick={() => onInsertEntity(ctrlEntity)}
                            className="cursor-pointer rounded border border-border/60 bg-background/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                          >
                            {ctrlId}
                          </button>
                        );
                      }
                      return (
                        <span
                          key={ctrlId}
                          className="rounded border border-border/60 bg-background/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {ctrlId}
                        </span>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {entity.commands.length > 0 && (
        <Card
          className={cn(
            'border-border/80 bg-card/90 transition-all',
            parsed.highlightedSections.has('evidence') && 'border-primary/60 ring-1 ring-primary/25',
          )}
        >
          <CardContent className="p-4 sm:p-5 space-y-3">
            <button
              type="button"
              onClick={() => setShowCommands((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between text-left"
            >
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-primary" />
                Verification Commands ({entity.commands.length})
              </span>
              {showCommands ? (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              )}
            </button>
            {showCommands && (
              <div className="space-y-2.5 pt-1">
                {entity.commands.map((cmd, idx) => (
                  <CommandBlock
                    key={`${cmd.command}-${idx}`}
                    description={cmd.tool ? `${cmd.tool}: ${cmd.description}` : cmd.description}
                    command={cmd.command}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ControlDetailCards({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: ControlEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  const parentFramework = index.byId.get(`fw:${entity.frameworkId}`);
  const [showAllRelated, setShowAllRelated] = React.useState(false);

  React.useEffect(() => {
    setShowAllRelated(false);
  }, [entity.id]);

  const visibleRelated = showAllRelated
    ? entity.relatedControls
    : entity.relatedControls.slice(0, 16);

  return (
    <div className="space-y-3">
      <Card
        className={cn(
          'border-border/80 bg-card/90 transition-all',
          parsed.highlightedSections.has('overview') && 'border-primary/60 ring-1 ring-primary/25',
        )}
      >
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {parentFramework && (
                <button
                  type="button"
                  onClick={() => onInsertEntity(parentFramework)}
                  className="cursor-pointer rounded border border-border/70 bg-background px-2 py-0.5 font-mono text-[11px] font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                >
                  {entity.frameworkName}
                </button>
              )}
              <Badge variant="outline" className="font-mono text-[11px]">
                {entity.familyName || entity.family}
              </Badge>
            </div>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {entity.isRiskList ? 'OWASP Risk' : 'Control'}
            </Badge>
          </div>

          <p className="text-sm sm:text-[15px] leading-relaxed text-foreground">
            {highlightTextWithTopics(entity.description, parsed.topics)}
          </p>

          {entity.relatedControls.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Mapped & Related Controls ({entity.relatedControls.length})
                </span>
                {entity.relatedControls.length > 16 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRelated((v) => !v)}
                    className="cursor-pointer font-mono text-[11px] text-primary hover:underline"
                  >
                    {showAllRelated ? 'Show fewer' : `Show all (${entity.relatedControls.length})`}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {visibleRelated.map((rel) => {
                  const resolved = resolveControlRef(rel, index, entity.frameworkId);
                  if (resolved.entity && resolved.entity.id !== entity.id) {
                    const targetEntity = resolved.entity;
                    return (
                      <button
                        key={rel}
                        type="button"
                        onClick={() => onInsertEntity(targetEntity)}
                        className="inline-flex cursor-pointer items-center rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      >
                        + {resolved.label}
                      </button>
                    );
                  }
                  return (
                    <a
                      key={rel}
                      href={resolved.url}
                      className="inline-flex items-center rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                    >
                      {resolved.label}
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function EntityDetailSwitch({
  entity,
  parsed,
  index,
  onInsertEntity,
}: {
  entity: ExplorerEntity;
  parsed: ParsedComposerState;
  index: FedRamp20xExplorerIndex;
  onInsertEntity: (entity: ExplorerEntity) => void;
}) {
  switch (entity.kind) {
    case 'ksi':
      return (
        <KSIDetailCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
    case 'frmr-process':
      return (
        <FRMRProcessCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
    case 'family':
      return (
        <FamilyDetailCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
    case 'framework':
      return (
        <FrameworkDetailCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
    case 'playbook':
      return (
        <PlaybookDetailCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
    case 'control':
      return (
        <ControlDetailCards
          key={entity.id}
          entity={entity}
          parsed={parsed}
          index={index}
          onInsertEntity={onInsertEntity}
        />
      );
  }
}

function CompareView({
  entities,
  index,
  comparePairIds,
  onComparePairChange,
}: {
  entities: ExplorerEntity[];
  index: FedRamp20xExplorerIndex;
  comparePairIds?: [string, string] | null;
  onComparePairChange?: (pair: [string, string]) => void;
}) {
  const isControlled = comparePairIds !== undefined;
  const [localPair, setLocalPair] = React.useState<[string, string] | null>(null);
  const activePair = React.useMemo(
    () => resolveComparePair(entities, isControlled ? comparePairIds : localPair),
    [comparePairIds, entities, isControlled, localPair],
  );
  if (!activePair) return null;

  const [left, right] = activePair;
  const cmp = compareEntities(left, right, index);

  const updatePair = (nextLeftId: string, nextRightId: string) => {
    const nextPair: [string, string] = [nextLeftId, nextRightId];
    if (!isControlled) {
      setLocalPair(nextPair);
    }
    onComparePairChange?.(nextPair);
  };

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
              const nextRight = nextLeft === right.id ? left.id : right.id;
              updatePair(nextLeft, nextRight);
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
              const nextLeft = nextRight === left.id ? right.id : left.id;
              updatePair(nextLeft, nextRight);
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

          {/* Shared Controls / Families & Tooling */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-border/50">
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {cmp.overlapKind === 'families' && left.kind === 'framework' && right.kind === 'framework'
                  ? `Shared ${left.familyLabel === right.familyLabel ? left.familyLabel : 'Families'} (${cmp.sharedItems.length})`
                  : left.kind === 'framework' || right.kind === 'framework'
                    ? `Matched ${(left.kind === 'framework' ? left : right).code} Controls (${cmp.sharedItems.length})`
                    : left.kind !== 'playbook' &&
                        left.kind !== 'control' &&
                        right.kind !== 'playbook' &&
                        right.kind !== 'control'
                      ? `Shared NIST 800-53 Controls (${cmp.sharedItems.length})`
                      : `Shared Controls (${cmp.sharedItems.length})`}
              </div>
              {cmp.sharedItems.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {cmp.sharedItems.map((item) =>
                    item.url ? (
                      <a
                        key={item.key}
                        href={item.url}
                        title={item.title}
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 hover:underline"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <span
                        key={item.key}
                        title={item.title}
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300"
                      >
                        {item.label}
                      </span>
                    ),
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {cmp.overlapKind === 'families'
                    ? 'No directly overlapping family codes.'
                    : 'No directly overlapping control IDs.'}
                </p>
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
  comparePairIds,
  onComparePairChange,
  onApplyPrompt,
  onInsertEntity,
}: EntityPreviewStageProps) {
  const { entities, glossaryTerms } = parsed;
  const frameworkSelection = entities.filter(entity => entity.kind === 'framework');
  const frameworkHref = frameworkSelection.length === entities.length && entities.length >= 2 && entities.length <= MAX_COMPARISON_FRAMEWORKS
    ? frameworkComparisonUrl(frameworkSelection.map(fw => fw.frameworkId))
    : null;
  const canCompare = entities.length >= 2 && !frameworkHref;
  const isCompareMode = parsed.command === 'compare' && canCompare;
  const [userTab, setUserTab] = React.useState<{ value: string; forCompareCommand: boolean } | null>(null);

  // Derive the valid active tab synchronously during render (eliminates 1-frame blank tabs
  // and StrictMode ref-mutation races).
  const activeTab = React.useMemo(() => {
    if (isCompareMode) {
      if (userTab?.forCompareCommand) {
        if (userTab.value === COMPARE_TAB) return COMPARE_TAB;
        if (entities.some((e) => e.id === userTab.value)) return userTab.value;
      }
      return COMPARE_TAB;
    }

    if (userTab && !userTab.forCompareCommand) {
      if (userTab.value === COMPARE_TAB && canCompare) return COMPARE_TAB;
      if (entities.some((e) => e.id === userTab.value)) return userTab.value;
    }

    return entities[0]?.id ?? '';
  }, [canCompare, entities, isCompareMode, userTab]);

  const handleTabChange = React.useCallback(
    (nextTab: string) => {
      setUserTab({ value: nextTab, forCompareCommand: isCompareMode });
    },
    [isCompareMode],
  );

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
            <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-3">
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
                {frameworkHref && (
                  <a href={frameworkHref} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                    <ArrowLeftRight className="h-3.5 w-3.5" />Compare selected frameworks
                  </a>
                )}
              </div>

              {entities.map((entity) => (
                <TabsContent key={entity.id} value={entity.id} className="space-y-3 mt-0">
                  <EntityIdentityHeader entity={entity} />
                  <EntityDetailSwitch
                    entity={entity}
                    parsed={parsed}
                    index={index}
                    onInsertEntity={onInsertEntity}
                  />
                </TabsContent>
              ))}

              {canCompare && (
                <TabsContent value={COMPARE_TAB} className="mt-0">
                  <CompareView
                    entities={entities}
                    index={index}
                    comparePairIds={comparePairIds}
                    onComparePairChange={onComparePairChange}
                  />
                </TabsContent>
              )}
            </Tabs>
          ) : (
            selectedEntity && (
              <div className="space-y-3">
                <EntityIdentityHeader entity={selectedEntity} />
                <EntityDetailSwitch
                  entity={selectedEntity}
                  parsed={parsed}
                  index={index}
                  onInsertEntity={onInsertEntity}
                />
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
                Type @ or a framework, control, or playbook code (like NIST 800-53, HIPAA, LLM01, or KSI-IAM-APM) to inspect matching guidance.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Follow-up Suggestion Chips */}
      {followUps.length > 0 && (
        <Toolbar aria-label="Suggested follow-up compliance queries" className="flex-wrap">
          {followUps.map((chip) => (
            <ToolbarButton
              key={chip.id}
              type="button"
              onClick={() => onApplyPrompt(chip.value)}
            >
              <span>{chip.label}</span>
            </ToolbarButton>
          ))}
        </Toolbar>
      )}
    </div>
  );
}
