import * as React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CommandBlock } from '@/components/ui/CommandBlock';
import { TermPopover } from '@/components/ui/term-popover';
import { useAIProviderState } from '@/components/ai/useAIProviderState';
import { requestOpenAIChat, requestOpenAISettings } from '@/lib/ai-chat-events';
import { PROVIDERS } from '@/lib/ai/providers';
import { slugifyControlId } from '@/lib/slugify';
import type { DeterministicBrief, ExplorerEntity } from '@/lib/compliance-explorer/types';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  KeyRound,
  Terminal,
  X,
} from 'lucide-react';

interface DeterministicBriefCardProps {
  brief: DeterministicBrief;
  primaryEntity?: ExplorerEntity;
  onDismiss?: () => void;
}

export function DeterministicBriefCard({
  brief,
  primaryEntity,
  onDismiss,
}: DeterministicBriefCardProps) {
  const { hasProvider, activeProvider } = useAIProviderState({ initialHasProvider: null });
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const copyTimerRef = React.useRef<number | null>(null);
  const [showCommands, setShowCommands] = React.useState(!primaryEntity);

  const clearCopyTimer = React.useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    return clearCopyTimer;
  }, [clearCopyTimer]);

  React.useEffect(() => {
    setShowCommands(!primaryEntity);
    clearCopyTimer();
    setCopiedPrompt(false);
  }, [primaryEntity?.id, brief.title, clearCopyTimer]);

  const providerLabel = PROVIDERS[activeProvider]?.name || activeProvider;
  const hasEntitiesBelow = Boolean(primaryEntity);
  const summaryPoints = brief.summaryPoints.slice(0, 3);
  const requirementClauses = brief.requirementsHighlights.slice(0, 3);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(brief.groundedPrompt);
      clearCopyTimer();
      setCopiedPrompt(true);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedPrompt(false);
      }, 2000);
    } catch {
      // Clipboard may be unavailable in non-secure contexts.
    }
  };

  const handleAskConfiguredAgent = () => {
    let frameworkId: string | undefined;
    let controlSlug: string | undefined;
    let controlTitle: string | undefined = primaryEntity?.title;

    if (primaryEntity) {
      if (primaryEntity.kind === 'ksi') {
        frameworkId = 'fedramp-20x-ksi';
        controlSlug = slugifyControlId(primaryEntity.code);
      } else if (primaryEntity.kind === 'frmr-process' || primaryEntity.kind === 'family') {
        frameworkId = 'fedramp-20x-ksi';
      } else if (primaryEntity.kind === 'framework') {
        frameworkId = primaryEntity.frameworkId;
      } else if (primaryEntity.kind === 'control') {
        frameworkId = primaryEntity.frameworkId;
        controlSlug = slugifyControlId(primaryEntity.code);
      } else if (primaryEntity.kind === 'playbook') {
        frameworkId = primaryEntity.controlMappings[0]?.frameworkId;
      }
    }

    requestOpenAIChat({
      prompt: brief.groundedPrompt,
      frameworkId,
      controlSlug,
      controlTitle,
      newThread: true,
    });
  };

  return (
    <Card className="border-primary/30 bg-card/95 shadow-sm">
      <CardHeader className="pb-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            {brief.command && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="font-mono text-[11px]">
                  /{brief.command}
                </Badge>
              </div>
            )}
            <CardTitle className="text-base sm:text-lg leading-snug">{brief.title}</CardTitle>
          </div>
          {onDismiss && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 text-muted-foreground"
              aria-label="Dismiss brief"
              onClick={onDismiss}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3.5">
        {/* Concise summary bullets */}
        <ul className="space-y-1.5 text-sm text-foreground/95 leading-relaxed">
          {summaryPoints.map((point, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              <span className="min-w-0">{point}</span>
            </li>
          ))}
        </ul>

        {/* Highlighted FRMR Clauses */}
        {requirementClauses.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Key FRMR Requirements
            </h4>
            <div className="grid grid-cols-1 gap-1.5">
              {requirementClauses.map((req) => (
                <div
                  key={req.id}
                  className="rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-foreground">{req.id}</span>
                    <Badge variant="outline" className="text-[10px] font-mono py-0">
                      {req.keyword}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground ml-auto font-mono">
                      {req.source}
                    </span>
                  </div>
                  <p className="text-muted-foreground leading-relaxed">{req.statement}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Compact summary row for controls, glossary & CLI commands */}
        {(brief.relatedControls.length > 0 ||
          brief.glossaryTerms.length > 0 ||
          brief.commandSnippets.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50 text-xs">
            {brief.relatedControls.length > 0 && (
              hasEntitiesBelow ? (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {brief.relatedControls.length} mapped 800-53 controls below
                </Badge>
              ) : (
                brief.relatedControls.slice(0, 8).map((ctrl) => (
                  <a
                    key={ctrl.id}
                    href={ctrl.url}
                    className="inline-flex items-center rounded border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    {ctrl.id}
                  </a>
                ))
              )
            )}

            {brief.glossaryTerms.slice(0, 3).map((term) => (
              <TermPopover key={term.id} term={term}>
                {term.term}
              </TermPopover>
            ))}

            {brief.commandSnippets.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCommands((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2 py-0.5 font-mono text-[11px] text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors ml-auto"
              >
                <Terminal className="h-3 w-3" />
                <span>
                  {showCommands ? 'Hide' : 'Preview'} {brief.commandSnippets.length} CLI{' '}
                  {brief.commandSnippets.length === 1 ? 'query' : 'queries'}
                </span>
                {showCommands ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        )}

        {/* Collapsible Programmatic Query Snippets */}
        {showCommands && brief.commandSnippets.length > 0 && (
          <div className="space-y-2 pt-1">
            {brief.commandSnippets.slice(0, 3).map((snip, idx) => (
              <CommandBlock
                key={`${snip.sourceLabel}-${snip.toolName}-${idx}`}
                description={`${snip.sourceLabel} · ${snip.toolName}: ${snip.description}`}
                command={snip.command}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border/60">
          {hasProvider === true ? (
            <Button type="button" size="sm" onClick={handleAskConfiguredAgent}>
              Ask {providerLabel}
            </Button>
          ) : hasProvider === false ? (
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => requestOpenAISettings()}
              className="gap-1.5"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Connect AI</span>
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" disabled className="gap-1.5">
              <span>Checking AI...</span>
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCopyPrompt}
            className="gap-1.5"
          >
            {copiedPrompt ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy prompt</span>
              </>
            )}
          </Button>

          <a
            href="/agent-api"
            className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-foreground/35 transition-colors"
          >
            <span>Agent API</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
