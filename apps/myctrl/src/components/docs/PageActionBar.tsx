import * as React from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Link as LinkIcon,
  Mic,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { FrameworkConfig } from '@/data/types';
import { useTransientFeedback } from '@/hooks/useTransientFeedback';
import { getOfficialDownloadLabel, getOfficialDownloadUrl } from '@/lib/export';
import { cn } from '@/lib/utils';

const SITE_ORIGIN = 'https://myctrl.tools';

export interface PageActionBarExportConfig {
  config: FrameworkConfig;
  controlCount?: number;
  filters?: Record<string, string>;
}

export interface PageActionBarProps {
  pageTitle: string;
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  markdown?: string;
  markdownUrl?: string;
  isExternalOnly?: boolean;
  officialUrl?: string;
  showMockAudit?: boolean;
  copyId?: string;
  showCopyPermalink?: boolean;
  exportConfig?: PageActionBarExportConfig;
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

const SPLIT_PILL_CLASS =
  'inline-flex items-center rounded-md border border-border/70 bg-card/40 overflow-hidden divide-x divide-border/70';

const SPLIT_SEGMENT_CLASS =
  'inline-flex h-9 sm:h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-foreground/90 hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer whitespace-nowrap';

/** Stripe/Vercel-inspired utility strip placed beneath documentation page titles. */
export function PageActionBar({
  pageTitle,
  frameworkId,
  controlSlug,
  controlTitle,
  assessmentQuestions,
  markdown,
  markdownUrl,
  isExternalOnly = false,
  officialUrl,
  showMockAudit = false,
  copyId,
  showCopyPermalink = false,
  exportConfig,
  className,
}: PageActionBarProps) {
  type ExportState =
    | { status: 'idle' }
    | { status: 'exporting'; format: 'csv' | 'json' }
    | { status: 'error'; message: string };

  const llmCopyFeedback = useTransientFeedback<boolean>(1800);
  const promptCopyFeedback = useTransientFeedback<boolean>(1800);
  const quickCopyFeedback = useTransientFeedback<'id' | 'link'>(1800);
  const agentCopyFeedback = useTransientFeedback<string>(1800);
  const [exportState, setExportState] = React.useState<ExportState>({ status: 'idle' });
  const [agentOpen, setAgentOpen] = React.useState(false);

  const copyingLlmRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const llmCopied = llmCopyFeedback.value === true;
  const promptCopied = promptCopyFeedback.value === true;
  const copiedQuick = quickCopyFeedback.value;
  const copiedAgentKey = agentCopyFeedback.value;
  const isExporting = exportState.status === 'exporting';

  const resolvedMarkdownAbsoluteUrl = markdownUrl ? resolveAbsoluteUrl(markdownUrl) : null;
  const exportOfficialUrl = exportConfig
    ? getOfficialDownloadUrl(exportConfig.config.id, exportConfig.config)
    : null;
  const exportFilterLabel = exportConfig?.filters
    ? Object.values(exportConfig.filters).filter(Boolean).join(', ')
    : null;

  const externalPrompt = isExternalOnly
    ? [
        `Help me work with ${pageTitle}${frameworkId ? ` (${frameworkId})` : ''}.`,
        'Note: verbatim standard prose is not redistributed on myctrl.tools due to publisher licensing.',
        officialUrl ? `Official publisher source: ${officialUrl}` : null,
        frameworkId
          ? `Published public-domain crosswalk & reference metadata: ${SITE_ORIGIN}/frameworks/${frameworkId}`
          : null,
        resolvedMarkdownAbsoluteUrl ? `Reference summary: ${resolvedMarkdownAbsoluteUrl}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `Read ${resolvedMarkdownAbsoluteUrl || `${SITE_ORIGIN}/llms.txt`} first before answering.`,
        `Summarize key requirements, implementation checks, and audit evidence for ${pageTitle}.`,
      ].join('\n');

  const agentSnippet = [
    'Verify security control requirements, crosswalks, and commands against https://myctrl.tools/SKILL.md (or the read-only MCP server at https://myctrl.tools/mcp) instead of relying on memory.',
    'Discovery index: https://myctrl.tools/llms.txt',
    resolvedMarkdownAbsoluteUrl ? `Current page Markdown: ${resolvedMarkdownAbsoluteUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const agentTabs = [
    {
      id: 'claude',
      label: 'Claude Code',
      description: 'Connect the read-only MCP server and install the portable skill file:',
      command: [
        'claude mcp add --transport http myctrl https://myctrl.tools/mcp',
        'mkdir -p ~/.claude/skills/myctrl && curl -fsSL https://myctrl.tools/SKILL.md -o ~/.claude/skills/myctrl/SKILL.md',
      ].join('\n'),
    },
    {
      id: 'codex',
      label: 'Codex',
      description: 'Register the MCP server or install the skill in ~/.codex/skills:',
      command: [
        'codex mcp add myctrl --url https://myctrl.tools/mcp',
        'mkdir -p ~/.codex/skills/myctrl && curl -fsSL https://myctrl.tools/SKILL.md -o ~/.codex/skills/myctrl/SKILL.md',
      ].join('\n'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      description: 'Add the MCP server to .cursor/mcp.json or install the project rule:',
      command: [
        '# .cursor/mcp.json -> { "mcpServers": { "myctrl": { "url": "https://myctrl.tools/mcp" } } }',
        'mkdir -p .cursor/rules && curl -fsSL https://myctrl.tools/SKILL.md -o .cursor/rules/myctrl.mdc',
      ].join('\n'),
    },
    {
      id: 'mcp',
      label: 'MCP / curl',
      description: 'Fetch raw Markdown or query the read-only JSON-RPC MCP endpoint directly:',
      command: [
        resolvedMarkdownAbsoluteUrl
          ? `curl -fsSL ${resolvedMarkdownAbsoluteUrl}`
          : `curl -fsSL -H "Accept: text/markdown" ${SITE_ORIGIN}/frameworks/nist-800-53-r5/ac-2`,
        `curl -fsSL ${SITE_ORIGIN}/mcp`,
      ].join('\n'),
    },
  ];

  const handleCopyForLlm = async () => {
    if (copyingLlmRef.current) return;
    copyingLlmRef.current = true;
    try {
      let text = isExternalOnly ? externalPrompt : markdown;
      if (!text && markdownUrl) {
        try {
          const res = await fetch(markdownUrl);
          if (res.ok) {
            text = await res.text();
          }
        } catch {
          // Fallback below.
        }
      }
      if (!text) {
        text =
          resolvedMarkdownAbsoluteUrl ||
          (typeof window !== 'undefined' ? window.location.href : pageTitle);
      }

      if ((await copyText(text)) && mountedRef.current) {
        llmCopyFeedback.trigger(true);
      }
    } finally {
      copyingLlmRef.current = false;
    }
  };

  const handleCopyPrompt = async () => {
    if ((await copyText(externalPrompt)) && mountedRef.current) {
      promptCopyFeedback.trigger(true);
    }
  };

  const handleQuickCopy = async (kind: 'id' | 'link') => {
    const value =
      kind === 'id'
        ? copyId ?? pageTitle
        : typeof window !== 'undefined'
          ? window.location.href
          : resolvedMarkdownAbsoluteUrl?.replace(/\.md$/, '') ?? SITE_ORIGIN;
    if ((await copyText(value)) && mountedRef.current) {
      quickCopyFeedback.trigger(kind);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!exportConfig || isExporting) return;
    setExportState({ status: 'exporting', format });
    try {
      const [{ loadFrameworkDataset }, { filterControlsForExport }, { exportControls }] =
        await Promise.all([
          import('@/lib/client-framework-data'),
          import('@/lib/export-filter'),
          import('@/lib/export'),
        ]);
      const dataset = await loadFrameworkDataset(exportConfig.config.id);
      const resolvedControls = filterControlsForExport(
        dataset.controls,
        exportConfig.config,
        exportConfig.filters,
      );
      exportControls(resolvedControls, exportConfig.config, format, exportConfig.filters);
      if (mountedRef.current) {
        setExportState({ status: 'idle' });
      }
    } catch (err) {
      if (mountedRef.current) {
        setExportState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Export failed. Please try again.',
        });
      }
    }
  };

  const handleCopyAgentValue = async (key: string, value: string) => {
    if ((await copyText(value)) && mountedRef.current) {
      agentCopyFeedback.trigger(key);
    }
  };

  const encodedPrompt = encodeURIComponent(externalPrompt);
  const showPageSection = Boolean(markdownUrl || !isExternalOnly || copyId || showCopyPermalink);
  const showAgentApiLink = markdownUrl !== '/agent-api.md';

  return (
    <>
      <div className={cn('flex flex-wrap items-center gap-2 pt-0.5 text-xs', className)}>
        <div className={SPLIT_PILL_CLASS}>
          {(markdown || markdownUrl || isExternalOnly) && (
            <button type="button" className={SPLIT_SEGMENT_CLASS} onClick={handleCopyForLlm}>
              {llmCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              )}
              <span>{llmCopied ? 'Copied' : isExternalOnly ? 'Copy prompt' : 'Copy page'}</span>
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="More page, export, and AI actions"
              title="Markdown, export, AI apps, and MCP setup"
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {showPageSection && (
                <>
                  <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                    Page &amp; Markdown
                  </DropdownMenuLabel>
                  {markdownUrl && (
                    <DropdownMenuItem
                      className="py-2 text-xs"
                      render={<a href={markdownUrl} />}
                    >
                      <FileCode2 className="h-3.5 w-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                      <span>View as Markdown</span>
                    </DropdownMenuItem>
                  )}
                  {!isExternalOnly && (
                    <DropdownMenuItem
                      className="py-2 text-xs"
                      onSelect={() => void handleCopyPrompt()}
                    >
                      <Copy className="h-3.5 w-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                      <span>{promptCopied ? 'Prompt copied' : 'Copy AI prompt'}</span>
                    </DropdownMenuItem>
                  )}
                  {copyId && (
                    <DropdownMenuItem
                      className="py-2 text-xs"
                      onSelect={() => void handleQuickCopy('id')}
                    >
                      {copiedQuick === 'id' ? (
                        <Check className="h-3.5 w-3.5 mr-2 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span>{copiedQuick === 'id' ? 'Copied ID' : `Copy ${copyId}`}</span>
                    </DropdownMenuItem>
                  )}
                  {showCopyPermalink && (
                    <DropdownMenuItem
                      className="py-2 text-xs"
                      onSelect={() => void handleQuickCopy('link')}
                    >
                      {copiedQuick === 'link' ? (
                        <Check className="h-3.5 w-3.5 mr-2 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <LinkIcon className="h-3.5 w-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span>{copiedQuick === 'link' ? 'Copied permalink' : 'Copy permalink'}</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                </>
              )}

              {exportConfig && (
                <>
                  <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                    Export Controls
                    {exportConfig.controlCount !== undefined && (
                      <span className="ml-1 font-mono font-normal">
                        ({exportConfig.controlCount}
                        {exportFilterLabel ? ` · ${exportFilterLabel}` : ''})
                      </span>
                    )}
                  </DropdownMenuLabel>
                  {exportOfficialUrl ? (
                    <DropdownMenuItem
                      className="py-2 text-xs"
                      render={
                        <a
                          href={exportOfficialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      <Download className="h-3.5 w-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                      <span>{getOfficialDownloadLabel(exportConfig.config.id, exportConfig.config)}</span>
                      <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" aria-hidden="true" />
                    </DropdownMenuItem>
                  ) : (
                    <>
                      <DropdownMenuItem
                        className="py-2 text-xs"
                        disabled={isExporting}
                        onSelect={() => void handleExport('csv')}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 mr-2 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>
                          {exportState.status === 'exporting' && exportState.format === 'csv'
                            ? 'Exporting CSV…'
                            : 'Export CSV'}
                        </span>
                        <span className="ml-auto text-[11px] text-muted-foreground">Sheets</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="py-2 text-xs"
                        disabled={isExporting}
                        onSelect={() => void handleExport('json')}
                      >
                        <FileJson className="h-3.5 w-3.5 mr-2 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                        <span>
                          {exportState.status === 'exporting' && exportState.format === 'json'
                            ? 'Exporting JSON…'
                            : 'Export JSON'}
                        </span>
                        <span className="ml-auto text-[11px] text-muted-foreground">API / GRC</span>
                      </DropdownMenuItem>
                      {exportState.status === 'error' && (
                        <div className="px-2 py-1.5 text-[11px] text-destructive" role="alert">
                          {exportState.message}
                        </div>
                      )}
                    </>
                  )}
                  <DropdownMenuSeparator />
                </>
              )}

              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                Open in AI
              </DropdownMenuLabel>
              <DropdownMenuItem
                className="py-2 text-xs"
                render={
                  <a
                    href={`https://claude.ai/new?q=${encodedPrompt}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <span>Open in Claude</span>
                <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuItem
                className="py-2 text-xs"
                render={
                  <a
                    href={`https://chatgpt.com/?q=${encodedPrompt}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <span>Open in ChatGPT</span>
                <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuItem
                className="py-2 text-xs"
                render={
                  <a
                    href={`https://www.perplexity.ai/search?q=${encodedPrompt}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <span>Open in Perplexity</span>
                <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="py-2 text-xs" onSelect={() => setAgentOpen(true)}>
                <Bot className="h-3.5 w-3.5 mr-2 text-primary" aria-hidden="true" />
                <span>Connect agent / MCP…</span>
              </DropdownMenuItem>
              {showAgentApiLink && (
                <DropdownMenuItem
                  className="py-2 text-xs"
                  render={<a href="/agent-api" />}
                >
                  <span>Agent API &amp; SKILL.md</span>
                  <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" aria-hidden="true" />
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {showMockAudit && (
          <button
            type="button"
            className={cn(SPLIT_SEGMENT_CLASS, 'h-11 rounded-md border border-border/70 bg-card/40')}
            data-ai-chat-trigger=""
            data-ai-tab="voice"
            data-ai-voice-mode="audit-interview"
            data-ai-framework-id={frameworkId}
            data-ai-control-slug={controlSlug}
            data-ai-control-title={controlTitle}
            data-ai-assessment-questions={assessmentQuestions && JSON.stringify(assessmentQuestions)}
          >
            <Mic className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Mock Audit</span>
          </button>
        )}
      </div>

      {/* External Agent Setup Dialog */}
      <Dialog
        open={agentOpen}
        onOpenChange={(open) => {
          setAgentOpen(open);
          if (!open) {
            agentCopyFeedback.clear();
          }
        }}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="text-base">Connect your coding agent</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Read standalone{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">.md</code>{' '}
              specs or connect to our read-only{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">/mcp</code>{' '}
              server — no API key required.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs min-w-0">
            <Tabs defaultValue="claude" className="w-full min-w-0">
              <TabsList className="grid w-full grid-cols-4 h-9">
                {agentTabs.map((tab) => (
                  <TabsTrigger key={tab.id} value={tab.id} className="text-xs px-2 py-1">
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {agentTabs.map((tab) => (
                <TabsContent key={tab.id} value={tab.id} className="mt-3 space-y-2.5 min-w-0">
                  <p className="text-muted-foreground leading-relaxed">{tab.description}</p>
                  <div className="rounded-lg border border-border/60 bg-muted/30 overflow-hidden min-w-0">
                    <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {tab.id === 'mcp' ? 'bash' : 'setup'}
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
                    <pre className="p-3 font-mono text-[11px] leading-relaxed text-foreground overflow-x-auto whitespace-pre">
                      {tab.command}
                    </pre>
                  </div>
                </TabsContent>
              ))}
            </Tabs>

            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                  CLAUDE.md / AGENTS.md snippet
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyAgentValue('snippet', agentSnippet)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer shrink-0"
                >
                  {copiedAgentKey === 'snippet' ? 'Copied' : 'Copy snippet'}
                </button>
              </div>
              <pre className="rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap">
                {agentSnippet}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/50 pt-3 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-muted-foreground">
                <a href="/SKILL.md" className="hover:text-foreground transition-colors">
                  /SKILL.md
                </a>
                <a href="/.well-known/agent-skills/index.json" className="hover:text-foreground transition-colors">
                  agent-skills
                </a>
                <a href="/mcp" className="hover:text-foreground transition-colors">
                  /mcp
                </a>
                <a href="/llms.txt" className="hover:text-foreground transition-colors">
                  /llms.txt
                </a>
                {markdownUrl && (
                  <a href={markdownUrl} className="text-foreground hover:text-primary transition-colors">
                    this-page.md
                  </a>
                )}
              </div>
              <a
                href="/agent-api"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline shrink-0"
              >
                <span>API guide</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
