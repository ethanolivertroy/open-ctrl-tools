import * as React from 'react';
import { Bot, Check, Copy, ExternalLink, FileCode2, Mic, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { requestOpenAIChat, requestOpenAISettings } from '@/lib/ai-chat-events';
import { cn } from '@/lib/utils';

const SITE_ORIGIN = 'https://myctrl.tools';

export interface PageActionBarProps {
  pageTitle: string;
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  askPrompt?: string;
  markdown?: string;
  markdownUrl?: string;
  showMockAudit?: boolean;
  className?: string;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function HairlineSep() {
  return (
    <span
      className="mx-1 hidden h-3.5 w-px bg-border/70 sm:inline-block"
      aria-hidden="true"
    />
  );
}

const ACTION_BTN_CLASS =
  'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer';

/** Stripe Docs-inspired page utility bar placed beneath documentation page titles. */
export function PageActionBar({
  pageTitle,
  frameworkId,
  controlSlug,
  controlTitle,
  assessmentQuestions,
  askPrompt,
  markdown,
  markdownUrl,
  showMockAudit = false,
  className,
}: PageActionBarProps) {
  const [llmCopied, setLlmCopied] = React.useState(false);
  const [markdownDialogCopied, setMarkdownDialogCopied] = React.useState(false);
  const [markdownOpen, setMarkdownOpen] = React.useState(false);
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [copiedAgentKey, setCopiedAgentKey] = React.useState<string | null>(null);

  const resolvedMarkdownAbsoluteUrl = markdownUrl
    ? markdownUrl.startsWith('http')
      ? markdownUrl
      : `${SITE_ORIGIN}${markdownUrl}`
    : null;

  const isFrameworkMarkdownUrl = Boolean(
    markdownUrl &&
      (markdownUrl.startsWith('/frameworks/') ||
        markdownUrl.startsWith('/risk-lists/') ||
        markdownUrl === '/playbooks.md'),
  );

  const agentSnippet = [
    'When referencing security compliance controls or implementation playbooks, fetch authoritative definitions from https://myctrl.tools/llms.txt (or directly from https://myctrl.tools/frameworks/<id>.md) instead of relying on memory.',
    resolvedMarkdownAbsoluteUrl && isFrameworkMarkdownUrl
      ? `Current page reference: ${resolvedMarkdownAbsoluteUrl}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopyForLlm = async () => {
    let text = markdown;
    if (!text && markdownUrl) {
      try {
        const res = await fetch(markdownUrl);
        if (res.ok) {
          text = await res.text();
        }
      } catch {
        // Fallback to URL copy below.
      }
    }
    if (!text) {
      text =
        resolvedMarkdownAbsoluteUrl ||
        (typeof window !== 'undefined' ? window.location.href : pageTitle);
    }

    if (await copyText(text)) {
      setLlmCopied(true);
      window.setTimeout(() => setLlmCopied(false), 1800);
    }
  };

  const handleCopyDialogMarkdown = async () => {
    if (!markdown) return;
    if (await copyText(markdown)) {
      setMarkdownDialogCopied(true);
      window.setTimeout(() => setMarkdownDialogCopied(false), 1800);
    }
  };

  const handleCopyAgentValue = async (key: string, value: string) => {
    if (await copyText(value)) {
      setCopiedAgentKey(key);
      window.setTimeout(() => setCopiedAgentKey((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  const defaultAskPrompt =
    askPrompt ??
    (controlSlug
      ? `Summarize what ${controlTitle ? `${controlTitle} (${controlSlug.toUpperCase()})` : controlSlug} requires, typical audit evidence artifacts, and verification commands.`
      : `Explain ${pageTitle} and how to prioritize implementation and evidence collection.`);

  return (
    <>
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-1 gap-y-1.5 border-y border-border/50 py-2 text-xs',
          className,
        )}
      >
        <button
          type="button"
          className={ACTION_BTN_CLASS}
          onClick={() =>
            requestOpenAIChat({
              tab: 'chat',
              frameworkId,
              controlSlug,
              controlTitle,
              assessmentQuestions,
              prompt: defaultAskPrompt,
            })
          }
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Ask about this page</span>
        </button>

        {(markdown || markdownUrl) && (
          <>
            <HairlineSep />
            <button type="button" className={ACTION_BTN_CLASS} onClick={handleCopyForLlm}>
              {llmCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{llmCopied ? 'Copied' : 'Copy for LLM'}</span>
            </button>
          </>
        )}

        {markdown ? (
          <>
            <HairlineSep />
            <button type="button" className={ACTION_BTN_CLASS} onClick={() => setMarkdownOpen(true)}>
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View as Markdown</span>
            </button>
          </>
        ) : markdownUrl ? (
          <>
            <HairlineSep />
            <a
              href={markdownUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={ACTION_BTN_CLASS}
            >
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View as Markdown</span>
            </a>
          </>
        ) : null}

        {showMockAudit && (
          <>
            <HairlineSep />
            <button
              type="button"
              className={ACTION_BTN_CLASS}
              onClick={() =>
                requestOpenAIChat({
                  tab: 'voice',
                  voiceMode: 'audit-interview',
                  frameworkId,
                  controlSlug,
                  controlTitle,
                  assessmentQuestions,
                })
              }
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mock Audit</span>
            </button>
          </>
        )}

        <HairlineSep />
        <button type="button" className={ACTION_BTN_CLASS} onClick={() => setAgentOpen(true)}>
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Set up agent</span>
        </button>
      </div>

      {/* View as Markdown dialog (when page has client-generated Markdown) */}
      {markdown && (
        <Dialog open={markdownOpen} onOpenChange={setMarkdownOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="text-base">{pageTitle} — Markdown</DialogTitle>
              <DialogDescription className="text-xs">
                Copy structured Markdown for Claude, ChatGPT, Codex, or local compliance notes.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <pre className="max-h-[55vh] overflow-auto rounded-lg border border-border/60 bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap select-all">
                {markdown}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {markdownUrl ? (
                  <a
                    href={markdownUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span>Open full framework .md</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span />
                )}
                <Button type="button" size="sm" onClick={handleCopyDialogMarkdown}>
                  {markdownDialogCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Markdown</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Set up agent dialog */}
      <Dialog open={agentOpen} onOpenChange={setAgentOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base">Use myctrl.tools with an agent</DialogTitle>
            <DialogDescription className="text-xs">
              Give coding and compliance agents direct access to authoritative Markdown endpoints or open the built-in assistant.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 text-xs">
            <div className="space-y-2">
              <div className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                Machine-readable endpoints
              </div>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60 bg-muted/20">
                {[
                  { key: 'llms', label: 'Catalog index', url: `${SITE_ORIGIN}/llms.txt` },
                  { key: 'llms-full', label: 'Full reference', url: `${SITE_ORIGIN}/llms-full.txt` },
                  ...(resolvedMarkdownAbsoluteUrl && isFrameworkMarkdownUrl
                    ? [{ key: 'current-md', label: 'Current Markdown', url: resolvedMarkdownAbsoluteUrl }]
                    : []),
                ].map((endpoint) => (
                  <div
                    key={endpoint.key}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="text-muted-foreground mr-2">{endpoint.label}:</span>
                      <a
                        href={endpoint.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-foreground hover:text-primary transition-colors break-all"
                      >
                        {endpoint.url}
                      </a>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 shrink-0 text-xs"
                      onClick={() => handleCopyAgentValue(endpoint.key, endpoint.url)}
                    >
                      {copiedAgentKey === endpoint.key ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedAgentKey === endpoint.key ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                  Instruction snippet (CLAUDE.md / AGENTS.md)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyAgentValue('snippet', agentSnippet)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  {copiedAgentKey === 'snippet' ? 'Copied' : 'Copy snippet'}
                </button>
              </div>
              <pre className="rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap">
                {agentSnippet}
              </pre>
            </div>

            <div className="space-y-2 border-t border-border/50 pt-4">
              <p className="text-muted-foreground leading-relaxed">
                This site also exposes WebMCP tools in the browser and includes GRCLanker using your own configured API key or local provider.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setAgentOpen(false);
                    requestOpenAIChat({
                      tab: 'chat',
                      frameworkId,
                      controlSlug,
                      controlTitle,
                      assessmentQuestions,
                    });
                  }}
                >
                  Open GRCLanker (⌘J)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAgentOpen(false);
                    requestOpenAISettings();
                  }}
                >
                  Configure Provider Keys
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
