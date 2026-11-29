import * as React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CommandBlock } from '@/components/ui/CommandBlock';
import { TermPopover } from '@/components/ui/term-popover';
import { useAIProviderState } from '@/components/ai/useAIProviderState';
import { requestOpenAIChat, requestOpenAISettings } from '@/lib/ai-chat-events';
import { PROVIDERS } from '@/lib/ai/providers';
import type { DeterministicBrief, ExplorerEntity } from '@/lib/compliance-explorer/types';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  KeyRound,
  Sparkles,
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
  const [showCommands, setShowCommands] = React.useState(!primaryEntity);

  React.useEffect(() => {
    setShowCommands(!primaryEntity);
  }, [primaryEntity, brief.title]);

  const providerLabel = PROVIDERS[activeProvider]?.name || activeProvider;
  const hasEntitiesBelow = Boolean(primaryEntity);
  const summaryPoints = brief.summaryPoints.slice(0, 3);
  const requirementClauses = brief.requirementsHighlights.slice(0, 3);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(brief.groundedPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      // Clipboard may be unavailable in non-secure contexts.
    }
  };

  const handleAskConfiguredAgent = () => {
    const controlSlug =
      primaryEntity?.kind === 'ksi' ? primaryEntity.code.toLowerCase() : undefined;
    requestOpenAIChat({
      prompt: brief.groundedPrompt,
      frameworkId: 'fedramp-20x-ksi',
      controlSlug,
      controlTitle: primaryEntity?.title,
      newThread: true,
    });
  };

  return (
    <Card className="border-primary/30 bg-card/95 shadow-sm">
      <CardHeader className="pb-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="font-mono text-[10px] uppercase tracking-wider border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              >
                Local Synthesis · $0 AI
              </Badge>
              {brief.command && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  /{brief.command}
                </Badge>
              )}
            </div>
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
                description={`${snip.sourceLabel} · ${snip.toolName} — ${snip.description}`}
                command={snip.command}
              />
            ))}
          </div>
        )}

        {/* Zero-Server-Bill BYOK / Subscription / External Agent Handoff */}
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3 sm:p-3.5 flex flex-col gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-foreground leading-snug">
              Want open-ended AI synthesis on top of this grounded FedRAMP 20x context?
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {hasProvider
                ? `Connected to ${providerLabel} via your local BYOK/OAuth credentials — $0 server cost.`
                : 'Use your own SuperGrok / X Premium subscription, API key, local Ollama, or copy into any external agent.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasProvider ? (
              <Button type="button" size="sm" onClick={handleAskConfiguredAgent} className="gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Ask GRCLanker ({providerLabel})</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => requestOpenAISettings()}
                className="gap-1.5"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Connect Grok / BYOK / Ollama</span>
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
                  <span>Copied prompt</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy grounded prompt</span>
                </>
              )}
            </Button>

            <a
              href="/agent-api"
              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-foreground/35 transition-colors"
            >
              <span>MCP / WebMCP</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
