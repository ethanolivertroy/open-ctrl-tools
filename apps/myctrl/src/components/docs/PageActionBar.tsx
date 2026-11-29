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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { requestOpenAIChat } from '@/lib/ai-chat-events';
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

function resolveAbsoluteUrl(pathOrUrl: string): string {
  return pathOrUrl.startsWith('http') ? pathOrUrl : `${SITE_ORIGIN}${pathOrUrl}`;
}

function HairlineSep() {
  return (
    <span
      className="mx-1 inline-block h-3.5 w-px shrink-0 bg-border/70"
      aria-hidden="true"
    />
  );
}

const ACTION_BTN_CLASS =
  'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer';

/** Stripe Docs-inspired utility strip placed beneath page titles. */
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
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [copiedAgentKey, setCopiedAgentKey] = React.useState<string | null>(null);

  const resolvedMarkdownAbsoluteUrl = markdownUrl ? resolveAbsoluteUrl(markdownUrl) : null;

  const agentSnippet = [
    'When implementing or reviewing security controls, verify exact wording, parameters, crosswalks, and verification commands against https://myctrl.tools/SKILL.md and static `.md` endpoints instead of relying on memory.',
    'Discovery index: https://myctrl.tools/llms.txt',
    'Static API reference: https://myctrl.tools/agent-api.md',
    resolvedMarkdownAbsoluteUrl ? `Current page Markdown: ${resolvedMarkdownAbsoluteUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const agentTabs = [
    {
      id: 'claude',
      label: 'Claude Code',
      description: 'Install myctrl.tools as a global Claude Code skill in `~/.claude/skills/myctrl/SKILL.md`.',
      command:
        'mkdir -p ~/.claude/skills/myctrl && curl -fsSL https://myctrl.tools/SKILL.md -o ~/.claude/skills/myctrl/SKILL.md',
    },
    {
      id: 'codex',
      label: 'Codex',
      description: 'Install myctrl.tools into `~/.codex/skills/myctrl/SKILL.md` for OpenAI Codex CLI.',
      command:
        'mkdir -p ~/.codex/skills/myctrl && curl -fsSL https://myctrl.tools/SKILL.md -o ~/.codex/skills/myctrl/SKILL.md',
    },
    {
      id: 'cursor',
      label: 'Cursor',
      description: 'Save myctrl.tools instructions as a project rule in `.cursor/rules/myctrl.mdc`.',
      command:
        'mkdir -p .cursor/rules && curl -fsSL https://myctrl.tools/SKILL.md -o .cursor/rules/myctrl.mdc',
    },
    {
      id: 'api',
      label: 'curl / API',
      description: 'Fetch standalone UTF-8 Markdown or static JSON directly with plain HTTP GET and CORS enabled.',
      command: [
        resolvedMarkdownAbsoluteUrl
          ? `curl -fsSL ${resolvedMarkdownAbsoluteUrl}`
          : `curl -fsSL ${SITE_ORIGIN}/SKILL.md`,
        `curl -fsSL ${SITE_ORIGIN}/data/frameworks/manifest.json | jq '.frameworks[] | {id, controlCount}'`,
      ].join('\n'),
    },
  ];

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
          'flex items-center gap-x-1 overflow-x-auto whitespace-nowrap scrollbar-none border-y border-border/50 py-2 text-xs -mx-1 px-1',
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

        {markdownUrl && (
          <>
            <HairlineSep />
            <a href={markdownUrl} className={ACTION_BTN_CLASS}>
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View as Markdown</span>
            </a>
          </>
        )}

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

      {/* External Agent Setup Dialog */}
      <Dialog open={agentOpen} onOpenChange={setAgentOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">Connect your coding agent to myctrl.tools</DialogTitle>
            <DialogDescription className="text-xs">
              Configure Claude Code, Codex, Cursor, or any script to read standalone `.md` control specs and static JSON directly — no API keys required.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 text-xs">
            <Tabs defaultValue="claude" className="w-full">
              <TabsList className="w-full grid grid-cols-4 h-9">
                {agentTabs.map((tab) => (
                  <TabsTrigger key={tab.id} value={tab.id} className="text-xs px-2 py-1">
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {agentTabs.map((tab) => (
                <TabsContent key={tab.id} value={tab.id} className="mt-3 space-y-2.5">
                  <p className="text-muted-foreground leading-relaxed">{tab.description}</p>
                  <div className="rounded-lg border border-border/60 bg-muted/30 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {tab.id === 'api' ? 'bash' : 'install command'}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => handleCopyAgentValue(`cmd-${tab.id}`, tab.command)}
                      >
                        {copiedAgentKey === `cmd-${tab.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedAgentKey === `cmd-${tab.id}` ? 'Copied' : 'Copy'}</span>
                      </Button>
                    </div>
                    <pre className="p-3 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap break-all">
                      {tab.command}
                    </pre>
                  </div>
                </TabsContent>
              ))}
            </Tabs>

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

            <div className="space-y-2">
              <div className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                Static Text & Agent Endpoints
              </div>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60 bg-muted/20">
                {[
                  { key: 'skill', label: 'Agent Skill', url: `${SITE_ORIGIN}/SKILL.md` },
                  { key: 'api-md', label: 'Static API (Markdown)', url: `${SITE_ORIGIN}/agent-api.md` },
                  { key: 'llms', label: 'Catalog index', url: `${SITE_ORIGIN}/llms.txt` },
                  { key: 'manifest', label: 'Framework manifest JSON', url: `${SITE_ORIGIN}/data/frameworks/manifest.json` },
                  ...(resolvedMarkdownAbsoluteUrl
                    ? [{ key: 'current-md', label: 'This page (.md)', url: resolvedMarkdownAbsoluteUrl }]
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
              <span className="text-muted-foreground">
                Prefer interactive API docs?
              </span>
              <a
                href="/agent-api"
                className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
              >
                <span>Read full Static Agent API guide</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
